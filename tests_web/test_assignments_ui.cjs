'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const dir = path.resolve(__dirname,'../web_service/static');
const listeners = {}, requests = [], timers = new Map();
let timerId = 0;
const elements = Object.fromEntries(['app','modal','topbar','account-name','nav-today','nav-calendar','nav-assignments','toast','login-error'].map(id => [id,{innerHTML:'',textContent:'',hidden:true,classList:{toggle(){}},replaceChildren(){this.innerHTML='';}}]));
elements.modal.close = function(){this.open=false;};
elements.modal.showModal = function(){this.open=true;};
let signedIn = true, teamsAssignmentsEnabled = true, resolveAssignments, result = null;
let waitForClassroom = false, resolveClassroom;
let waitForClassroomRead = false, resolveClassroomRead;
let calendarExtras = [];
const now = Date.parse('2026-11-08T05:00:00Z');
const repost = {id:'event-1',source:'teams',kind:'event',title:'실험실 안전 점검 설명회',
 channel:'학년 채널',channel_id:'grade',start_date:'2026-11-08',end_date:'2026-11-08',time:'16:10',
 completed:false,source_url:'https://teams.microsoft.com/l/message/grade/1',
 related_sources:[
  {id:'event-1',channel:'학년 채널',channel_id:'grade',url:'https://teams.microsoft.com/l/message/grade/1'},
  {id:'event-2',channel:'학교 채널',channel_id:'school',url:'https://teams.microsoft.com/l/message/school/2'}
 ]};
const repostStates = [];
const classroomCourse = {key:'id:101',name:'학급',hidden:false};
let classroom = {connected:true,method:'google',announcement_analysis:false,courses:[classroomCourse],snapshot:{captured_at:now,items:[
 {kind:'assignment',title:'Classroom November assignment',course:'학급',submission_status:'working',due:'2026-11-29T15:30:00Z',url:'https://classroom.google.com/c/course/a/assignment/details'},
 {kind:'assignment',title:'Classroom due today',course:'학급',submission_status:'working',due:'2026-11-08'},
 {kind:'assignment',title:'Classroom submitted',course:'학급',submission_status:'submitted',due:'2026-11-06'},
 {kind:'assignment',title:'Classroom reclaimed',course:'학급',submission_status:'reclaimed',due:'2026-11-06'},
 {kind:'assignment',title:'Classroom status unknown',course:'학급'},
 {kind:'announcement',title:'Classroom announcement',course:'학급'}
]}};
const initialClassroom = classroom;
class Clock extends Date {constructor(...a){super(...(a.length ? a : [now]));} static now(){return now;}}
const item = (id,day,extra={}) => ({id,source:'assignment',kind:'assignment',title:id,channel:'물리실험',start_date:day,end_date:day,time:'23:59',due_at:day+'T14:59:00Z',completed:false,submission_status:'working',source_url:'https://teams.microsoft.com/l/entity/test',...extra});
const context = {
 window:{},location:{protocol:'https:',search:''},console,Intl,Date:Clock,Set,Map,AbortController,DOMException,URL,
 setTimeout(fn,delay){timers.set(++timerId,{fn,delay});return timerId;},clearTimeout(id){timers.delete(id);},
 document:{documentElement:{dataset:{mode:'school'}},hidden:false,querySelector(s){return s === '.classroom-card' ? elements.classroomCard : elements[s.slice(1)] || null;},querySelectorAll(){return [];},addEventListener(t,h){listeners[t]=h;}},
 async fetch(url,options){
  requests.push(url);
  let status=200,data;
  if(url==='/api/service') data={mode:'test-server',school_login:true,assignments_enabled:teamsAssignmentsEnabled,personal_agenda:true,classroom_enabled:true};
  else if(url==='/api/me'){status=signedIn?200:401;data={id:'student',name:'학생',csrf_token:'csrf'};}
  else if(url.startsWith('/api/assignments')) data=result || await new Promise(r=>{resolveAssignments=r;});
  else if(url==='/api/classroom' || url==='/api/classroom/refresh') {
   if(url.endsWith('/refresh')) assert.equal(options.method,'POST');
   data=url==='/api/classroom' && waitForClassroomRead ? await new Promise(r=>{resolveClassroomRead=r;}) :
    url.endsWith('/refresh') && waitForClassroom ? await new Promise(r=>{resolveClassroom=r;}) : classroom;
  }
  else if(url==='/api/classroom/google/announcement-analysis') {
   const {enabled} = JSON.parse(options.body);
   const events = enabled ? [{id:'101:21:event',title:'Extracted Classroom schedule',course:'학급',
    kind:'event',start_date:'2026-11-08',end_date:'2026-11-08',notes:'일정 요약'}] : [];
   classroom = {...classroom,announcement_analysis:enabled,snapshot:{...classroom.snapshot,events}};
   data = {enabled};
  }
  else if(url==='/api/classroom/courses/preference') {
   const body = JSON.parse(options.body);
   assert.deepEqual(body,{key:classroomCourse.key,hidden:true});
   data = classroom = {...classroom,courses:[{...classroomCourse,hidden:true}],snapshot:{...classroom.snapshot,items:[],events:[]}};
  }
  else if(url==='/api/today') data={date:'2026-11-08',teams:repostStates.length ? [] : [repost],personal:[]};
  else if(url==='/api/personal/today') data={date:'2026-11-08',personal:[]};
  else if(url.startsWith('/api/calendar')) data={items:calendarExtras};
  else if(url.startsWith('/api/events/') && options.method==='PATCH') {
   repostStates.push([url,JSON.parse(options.body)]); data={hidden:true};
  }
  else if(url==='/api/channels') data=[];
  else if(url==='/api/settings') data={preferences:{disabled_kinds:[]},connection:{state:'connected',background_enabled:true}};
  else if(url==='/api/changes') data={items:[]};
  else if(url==='/auth/logout'){signedIn=false;status=204;}
  else throw new Error('Unexpected '+url);
  return {status,ok:status<400,async json(){return data;}};
 }
};
vm.createContext(context);
for(const name of ['beta-calendar.js','beta-assignments.js','beta.js']) vm.runInContext(fs.readFileSync(path.join(dir,name),'utf8'),context);
const tick=()=>new Promise(r=>setImmediate(r));
const flush=async()=>{for(let i=0;i<12;i++) await tick();};
const click=dataset=>listeners.click({target:{closest(){return {dataset};}}});
(async()=>{
 await flush();
 assert.match(elements.app.innerHTML,/오늘 할 일/); // assignments must not block the agenda
 await click({detail:'event-1',source:'teams'});
 assert.match(elements.modal.innerHTML,/href="https:\/\/teams\.microsoft\.com\/l\/message\/grade\/1"/);
 assert.match(elements.modal.innerHTML,/href="https:\/\/teams\.microsoft\.com\/l\/message\/school\/2"/);
 await click({action:'hide-detail'});
 assert.deepEqual(repostStates,[
  ['/api/events/event-1/state',{hidden:true}],['/api/events/event-2/state',{hidden:true}]
 ]);
 await click({action:'assignments'});
 assert.match(elements.app.innerHTML,/불러오는 중/);
 assert.match(elements.app.innerHTML,/제출 상태는 Teams와 Google Classroom에서 가져와요/);
 assert.doesNotMatch(elements.app.innerHTML,/classroom-card|data-action="classroom-(disconnect|google-connect|analysis|courses)"/);
 assert.match(elements.app.innerHTML,/aria-label="Google Classroom 과제"/);
 assert.match(elements.app.innerHTML,/Classroom November assignment/);
 assert.match(elements.app.innerHTML,/11(?:월|\.)\s*30/);
 assert.doesNotMatch(elements.app.innerHTML,/Classroom announcement/);
 assert.doesNotMatch(elements.app.innerHTML,/Classroom submitted|Classroom reclaimed|Classroom status unknown/);
 elements.classroomCard = {outerHTML:''};
 classroom = {...classroom,snapshot:{captured_at:now+1,items:[
  {...classroom.snapshot.items[0],title:'Classroom updated assignment'},...classroom.snapshot.items.slice(1)
 ]}};
 const [timer,{fn}] = [...timers].find(([,t])=>t.delay===30000);
 timers.delete(timer);
 await fn();
 assert.match(elements.app.innerHTML,/Classroom updated assignment/);
 assert.doesNotMatch(elements.app.innerHTML,/Classroom announcement/);
 resolveAssignments({items:[],state:'permission_required',checked_at:0});
 await flush();
 assert.match(elements.app.innerHTML,/Teams 과제 연결하기/);
 assert.match(elements.app.innerHTML,/assignments=1&amp;background=1/);
 result={state:'connected',checked_at:now/1000,items:[
  item('upcoming','2026-11-12',{title:'<img src=x onerror=alert(1)>'}),
  item('today','2026-11-08'), item('overdue','2026-11-07'),
  item('done','2026-11-09',{completed:true,submission_status:'submitted'}),
  item('undated',null,{due_at:null,time:null})
 ]};
 const beforeRefresh = requests.length;
 classroom = {...classroom,snapshot:{...classroom.snapshot,captured_at:now+2,items:[
  {...classroom.snapshot.items[0],submission_status:'submitted'},...classroom.snapshot.items.slice(1)
 ]}};
 waitForClassroom = true;
 const refreshing = click({action:'refresh-assignments'});
 await flush();
 assert.match(elements.app.innerHTML,/data-action="refresh-assignments" disabled aria-busy="true"/);
 const duringRefresh = requests.length;
 await click({action:'refresh-assignments'});
 assert.equal(requests.length,duringRefresh);
 waitForClassroom = false;
 resolveClassroom(classroom);
 await refreshing;
 assert.ok(requests.slice(beforeRefresh).includes('/api/assignments?refresh=true'));
 assert.ok(requests.slice(beforeRefresh).includes('/api/classroom/refresh'));
 assert.match(elements.app.innerHTML,/data-action="refresh-assignments"[^>]*>과제 새로고침<\/button>/);
 assert.doesNotMatch(elements.app.innerHTML,/Classroom updated assignment/);
 classroom = {...classroom,snapshot:{...classroom.snapshot,captured_at:now+3,items:[
  {...classroom.snapshot.items[0],submission_status:'working'},...classroom.snapshot.items.slice(1)
 ]}};
 await click({action:'refresh-assignments'});
 assert.match(elements.app.innerHTML,/&lt;img/);
 assert.ok(!elements.app.innerHTML.includes('<img'));
 assert.ok(!elements.app.innerHTML.includes('data-complete'));
 assert.match(elements.app.innerHTML,/기한 없음/);
 await click({assignmentFilter:'completed'});
 assert.match(elements.app.innerHTML,/제출됨/);
 assert.match(elements.app.innerHTML,/Classroom submitted/);
 assert.doesNotMatch(elements.app.innerHTML,/Classroom reclaimed/);
 assert.ok(!elements.app.innerHTML.includes('data-detail="overdue"'));
 await click({assignmentFilter:'overdue'});
 assert.match(elements.app.innerHTML,/data-detail="overdue"/);
 assert.match(elements.app.innerHTML,/Classroom reclaimed/);
 assert.doesNotMatch(elements.app.innerHTML,/Classroom submitted/);
 await click({assignmentFilter:'all'});
 assert.match(elements.app.innerHTML,/Classroom status unknown/);
 assert.match(elements.app.innerHTML,/제출 상태 미확인/);
 await click({detail:'https://classroom.google.com/c/course/a/assignment/details',source:'classroom'});
 assert.match(elements.modal.innerHTML,/data-action="assignment-calendar-date"/);
 await click({action:'assignment-calendar-date'});
 assert.equal(elements.modal.open,false);
 assert.match(elements.app.innerHTML,/aria-pressed="true"[^>]*data-day="2026-11-30"/);
 const calendarOptions = elements.app.innerHTML.split('class="calendar-options"')[1].split('class="calendar-month-status')[0];
 assert.match(calendarOptions,/data-action="filters"[^>]*>팀즈 채널 표시<\/button>/);
 assert.match(calendarOptions,/data-action="classroom-courses"[^>]*>구클 수업 표시<\/button>/);
 assert.match(calendarOptions,/data-action="hidden"[^>]*>숨긴 일정<\/button>/);
 await click({action:'filters'});
 assert.equal(elements.modal.open,true);
 assert.match(elements.modal.innerHTML,/id="filters-form".*data-channel-query/);
 await click({action:'close'});
 listeners.change({target:{id:'calendar-source',value:'classroom'}});
 assert.match(elements.app.innerHTML,/data-source="classroom"/);
 assert.doesNotMatch(elements.app.innerHTML,/data-detail="upcoming"/);
 listeners.change({target:{id:'calendar-source',value:'all'}});
 await click({action:'calendar'});
 assert.match(elements.app.innerHTML,/class="single-event teams calendar-assignment" data-detail="upcoming"/);
 assert.match(elements.app.innerHTML,/class="single-event classroom calendar-assignment"[^>]*data-source="classroom"[^>]*>\s*<span class="single-title">Classroom updated assignment/);
 assert.match(elements.app.innerHTML,/class="dot calendar-assignment" aria-hidden="true"><\/i>과제/);
 await click({day:'2026-11-30'});
 assert.match(elements.app.innerHTML,/class="date-detail".*Classroom updated assignment/);
 await click({detail:'https://classroom.google.com/c/course/a/assignment/details',source:'classroom'});
 assert.match(elements.modal.innerHTML,/Google Classroom 원문/);
 assert.doesNotMatch(elements.modal.innerHTML,/hide-detail/);
 await click({detail:'upcoming',source:'assignment'});
 assert.match(elements.modal.innerHTML,/제출과 수정은 Teams에서/);
 assert.ok(!elements.modal.innerHTML.includes('hide-detail'));
 await click({action:'today'});
 assert.match(elements.app.innerHTML,/오늘 마감 과제/);
 assert.doesNotMatch(elements.app.innerHTML,/data-action="classroom-(disconnect|analysis)"/);
 assert.match(elements.app.innerHTML,/data-detail="today"/);
 assert.match(elements.app.innerHTML,/Classroom due today/);
 assert.doesNotMatch(elements.app.innerHTML,/Classroom announcement/);
 assert.match(elements.app.innerHTML,/마이페이지에서 AI 일정 추출/);
 assert.doesNotMatch(elements.app.innerHTML,/Classroom updated assignment|Classroom status unknown/);
 await click({action:'classroom-analysis'});
 assert.match(elements.modal.innerHTML,/공지 본문과 작성일을 OpenAI API에 보내/);
 assert.ok(!requests.includes('/api/classroom/google/announcement-analysis'));
 await click({action:'classroom-analysis-confirm',enabled:'true'});
 assert.match(elements.app.innerHTML,/Extracted Classroom schedule/);
 assert.doesNotMatch(elements.app.innerHTML,/Classroom announcement/);
 assert.doesNotMatch(elements.app.innerHTML,/classroom-card/);
 assert.equal((elements.app.innerHTML.match(/data-detail="101:21:event"/g) || []).length,1);
 await click({action:'calendar'});
 assert.match(elements.app.innerHTML,/class="single-event classroom"[^>]*data-source="classroom-event"[^>]*>\s*<span class="single-title">Extracted Classroom schedule/);
 const classroomPost = 'https://classroom.google.com/c/course/p/notice';
 const classroomWork = 'https://classroom.google.com/c/course/a/assignment/details';
 const teamsPost = 'https://teams.microsoft.com/l/message/course/3';
 const teamsRepost = 'https://teams.microsoft.com/l/message/another-course/3';
 const common = {title:'Classroom updated assignment',start_date:'2026-11-30',
   end_date:'2026-11-30',time:'00:30',kind:'event',cancelled:false};
 const notice = {...common,id:'101:22:event',course_id:'101',course:'학급',url:classroomPost,
   title:'Classroom updated assignment 안내'};
 classroom = {...classroom,snapshot:{...classroom.snapshot,captured_at:now+2,
   events:[...classroom.snapshot.events,notice]}};
 calendarExtras = [
   {...common,id:'cross-post',source:'teams',channel:'학급',source_url:teamsPost,related_sources:[
     {id:'cross-post',url:teamsPost,channel:'학급',channel_id:'course'},
     {id:'cross-repost',url:teamsRepost,channel:'다른 채널',channel_id:'another-course'},
   ]},
   {...common,id:'other-time',source:'teams',channel:'학급',time:'11:30',
     source_url:'https://teams.microsoft.com/l/message/course/4'},
 ];
 await click({action:'refresh'});
 await click({day:'2026-11-30'});
 assert.equal([...elements.app.innerHTML.matchAll(/data-detail="cross-post"/g)].length,2);
 assert.match(elements.app.innerHTML,/class="single-event teams calendar-assignment" data-detail="cross-post"/);
 assert.match(elements.app.innerHTML,/data-detail="other-time"/);
 assert.doesNotMatch(elements.app.innerHTML,/data-detail="101:22:event"|data-detail="https:\/\/classroom\.google\.com\/c\/course\/a\/assignment\/details"/);
 await click({detail:'cross-post',source:'teams'});
 for (const url of [classroomPost,classroomWork,teamsPost,teamsRepost]) {
   assert.equal(elements.modal.innerHTML.split(`href="${url}"`).length - 1, 1);
 }
 assert.doesNotMatch(elements.modal.innerHTML,/\/message\/course\/4/);
 await click({action:'close'});
 calendarExtras = [];
 await click({action:'refresh'});
 await click({detail:classroomWork,source:'classroom'});
 assert.ok(elements.modal.innerHTML.includes(`href="${classroomPost}"`));
 assert.ok(elements.modal.innerHTML.includes(`href="${classroomWork}"`));
 assert.doesNotMatch(elements.modal.innerHTML,/teams\.microsoft\.com/);
 await click({action:'today'});
 await click({action:'classroom-courses'});
 assert.match(elements.modal.innerHTML,/학급/);
 await click({action:'classroom-course-visibility',courseKey:classroomCourse.key});
 assert.doesNotMatch(elements.app.innerHTML,/Classroom updated assignment/);
 assert.match(elements.modal.innerHTML,/다시 표시/);
 await click({action:'calendar'});
 assert.doesNotMatch(elements.app.innerHTML,/Classroom updated assignment|Extracted Classroom schedule/);
 await click({action:'assignments'});
 assert.doesNotMatch(elements.app.innerHTML,/Classroom updated assignment/);
 result=null;
 waitForClassroom = true;
 const pending=click({action:'refresh-assignments'});
 await flush();
 const late=resolveAssignments;
 await click({action:'logout'});
 late({items:[item('private-late','2026-11-12')],state:'connected'});
 resolveClassroom({...classroom,snapshot:{captured_at:now+5,items:[
  {kind:'assignment',title:'private-classroom-late',course:'학급',submission_status:'working'}
 ]}});
 waitForClassroom = false;
 await pending; await flush();
 assert.match(elements.app.innerHTML,/Microsoft 로그인/);
 assert.doesNotMatch(elements.app.innerHTML,/private-late|private-classroom-late/);

 const afterLogout = requests.length;
 signedIn = true;
 teamsAssignmentsEnabled = false;
 classroom = initialClassroom;
 await click({action:'retry-boot'});
 await flush();
 assert.equal(elements['nav-assignments'].hidden,false);
 await click({action:'assignments'});
 assert.match(elements.app.innerHTML,/Classroom November assignment/);
 assert.match(elements.app.innerHTML,/data-action="refresh-assignments"[^>]*>과제 새로고침<\/button>/);
 assert.doesNotMatch(elements.app.innerHTML,/Teams 과제 연결하기/);
 const staleClassroom = classroom;
 waitForClassroomRead = true;
 const backgroundRefresh = click({action:'refresh'});
 await flush();
 assert.equal(typeof resolveClassroomRead,'function');
 const beforeClassroomRefresh = requests.length;
 classroom = {...classroom,snapshot:{...classroom.snapshot,captured_at:now+4,items:[
  {...classroom.snapshot.items[0],title:'Classroom manual refresh'},...classroom.snapshot.items.slice(1)
 ]}};
 await click({action:'refresh-assignments'});
 assert.ok(requests.slice(beforeClassroomRefresh).includes('/api/classroom/refresh'));
 assert.match(elements.app.innerHTML,/Classroom manual refresh/);
 waitForClassroomRead = false;
 resolveClassroomRead(staleClassroom);
 await backgroundRefresh;
 assert.match(elements.app.innerHTML,/Classroom manual refresh/);
 assert.ok(!requests.slice(afterLogout).some(url => url.startsWith('/api/assignments')));
 console.log('Assignments UI: independent loading, consent, status tabs, escaping, calendar, details and logout race passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});

