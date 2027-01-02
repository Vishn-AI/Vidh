import "./receivables-workspace.js";

const $ = selector => document.querySelector(selector);
let selectedId = null, busy = false, refreshHandle = null, activeMode = "chat";
async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { "content-type": "application/json", ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Vishn could not complete that request.");
  return data;
}
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function appendInlineMarkdown(parent, raw) {
  const text = String(raw ?? "");
  const tick = String.fromCharCode(96);
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|\x60[^\x60]+\x60)/g;
  let cursor = 0, match;
  while ((match = pattern.exec(text))) {
    if (match.index > cursor) parent.append(document.createTextNode(text.slice(cursor, match.index)));
    const token = match[0];
    const kind = token.startsWith("**") ? "strong" : token.startsWith(tick) ? "code" : "em";
    const node = document.createElement(kind);
    node.textContent = kind === "strong" ? token.slice(2, -2) : token.slice(1, -1);
    parent.append(node);
    cursor = pattern.lastIndex;
  }
  if (cursor < text.length) parent.append(document.createTextNode(text.slice(cursor)));
}
function renderAssistantContent(parent, raw) {
  const lines = String(raw ?? "").replace(/\r/g, "").split("\n");
  const fence = String.fromCharCode(96).repeat(3);
  let paragraph = [], list = null, listType = null, code = null;
  const flushParagraph = () => {
    if (!paragraph.length) return;
    const p = document.createElement("p");
    appendInlineMarkdown(p, paragraph.join(" "));
    parent.append(p); paragraph = [];
  };
  const flushList = () => { list = null; listType = null; };
  for (const line of lines) {
    if (line.trim().startsWith(fence)) {
      flushParagraph(); flushList();
      if (code) { parent.append(code); code = null; }
      else { code = document.createElement("pre"); code.append(document.createElement("code")); }
      continue;
    }
    if (code) {
      const target = code.querySelector("code");
      target.textContent += (target.textContent ? "\n" : "") + line;
      continue;
    }
    if (!line.trim()) { flushParagraph(); flushList(); continue; }
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      flushParagraph(); flushList();
      const node = document.createElement("h" + Math.min(3, heading[1].length));
      appendInlineMarkdown(node, heading[2]); parent.append(node); continue;
    }
    const item = line.match(/^\s*(?:[-*]|\d+\.)\s+(.+)$/);
    if (item) {
      flushParagraph();
      const type = /^\s*\d+\./.test(line) ? "ol" : "ul";
      if (!list || listType !== type) { flushList(); list = document.createElement(type); listType = type; parent.append(list); }
      const li = document.createElement("li"); appendInlineMarkdown(li, item[1]); list.append(li); continue;
    }
    flushList(); paragraph.push(line.trim());
  }
  flushParagraph(); flushList();
  if (code) parent.append(code);
}
const when = value => value ? new Date(value).toLocaleString([], {dateStyle:"medium",timeStyle:"short"}) : "—";
function message(role, content) {
  const node=document.createElement("article"); node.className="chat-message "+role;
  if(role==="user"){
    const bubble=document.createElement("div");bubble.className="user-bubble";bubble.textContent=content;node.append(bubble);
  }else{
    const avatar=document.createElement("div");avatar.className="message-avatar vishn-avatar";avatar.setAttribute("aria-hidden","true");avatar.textContent="|v⟩";
    const body=document.createElement("div");body.className="message-body";
    const label=document.createElement("div");label.className="assistant-label";label.textContent="Vishn";body.append(label);
    renderAssistantContent(body, content);
    node.append(avatar,body);
  }
  $("#messages").append(node);$("#welcome").classList.add("hidden");$("#conversation").scrollTop=$("#conversation").scrollHeight;return node;
}
function showVishnReply(reply){
  const node=message("assistant",reply.answer||"No answer was returned.");
  const body=node.querySelector(".message-body");
  const meta=document.createElement("div");meta.className="reply-meta";
  const engine=document.createElement("span");engine.textContent="Native workspace reasoning";
  const confidence=document.createElement("span");confidence.textContent="Confidence: "+(reply.confidence||"not stated");
  meta.append(engine,confidence);body.append(meta);
  if(reply.evidence?.length){
    const section=document.createElement("section");section.className="reply-detail";
    const heading=document.createElement("strong");heading.textContent="Evidence";section.append(heading);
    const list=document.createElement("ul");
    for(const item of reply.evidence){const li=document.createElement("li");li.textContent=(item.ref||"Source record")+(item.source?" · "+String(item.source).replace(/^sesha_/i,"vidh_").replaceAll("_"," "):"");list.append(li);}
    section.append(list);body.append(section);
  }
  if(reply.suggested_next_step){
    const next=document.createElement("section");next.className="reply-next";
    const label=document.createElement("span");label.textContent="SUGGESTED NEXT STEP";
    const text=document.createElement("p");text.textContent=reply.suggested_next_step;
    next.append(label,text);body.append(next);
  }
  if(reply.limitations?.length){
    const section=document.createElement("section");section.className="reply-detail reply-limits";
    const heading=document.createElement("strong");heading.textContent="Limitations";section.append(heading);
    const list=document.createElement("ul");
    for(const item of reply.limitations){const li=document.createElement("li");li.textContent=item;list.append(li);}
    section.append(list);body.append(section);
  }
  $("#conversation").scrollTop=$("#conversation").scrollHeight;
}
function setBusy(value){
  busy=value;$("#send-button").disabled=value;$("#send-button").textContent=value?"…":"↑";
  $("#prompt").disabled=value;
  document.body.classList.toggle("is-working",value);
  let status=$("#request-status");
  if(value&&!status){status=document.createElement("div");status.id="request-status";status.className="request-status";status.setAttribute("role","status");status.textContent="Reviewing the available workspace records";$("#messages").append(status);}
  if(!value&&status)status.remove();
  if(value)$("#conversation").scrollTop=$("#conversation").scrollHeight;
}
function statusLabel(status){return String(status||"active").replaceAll("_"," ");}
async function refreshRuntime(){
  try {
    const health = await api("/api/health");
    $("#runtime-dot").classList.toggle("online", health.ok === true);
    try {
      const h = await api("/api/runtime/status");
      $("#runtime-label").textContent = h.running ? "Runtime active" : "Runtime unavailable";
      $("#runtime-detail").textContent = h.mode === "event_driven_vishn_intelligence" ? "Event-driven · no idle polling" : h.mode;
      $("#header-state").textContent = h.running ? "Runtime active" : "Unavailable";
    } catch (error) {
      $("#runtime-label").textContent = "API online · storage unavailable";
      $("#runtime-detail").textContent = error.message || "Persistent workspace unavailable";
      $("#header-state").textContent = "Storage unavailable";
    }
  } catch (error) {
    $("#runtime-dot").classList.remove("online");
    $("#runtime-label").textContent = "Runtime unavailable";
    $("#runtime-detail").textContent = error.message || "Backend connection failed";
    $("#header-state").textContent = "Disconnected";
  }
}
async function refreshRecent(){
  const data=await api("/api/responsibilities"),items=data.responsibilities||[];
  $("#recent-list").innerHTML=items.length?items.slice(0,18).map(item=>'<button class="recent-link '+(item.id===selectedId?"selected":"")+'" data-id="'+esc(item.id)+'"><span class="recent-dot"></span><span>'+esc(item.title)+'</span></button>').join(""):'<p class="sidebar-empty">No tasks yet.</p>';
  document.querySelectorAll(".recent-link[data-id]").forEach(node=>node.addEventListener("click",()=>openTask(node.dataset.id)));
  return items;
}
function renderTask(item,assets=[]){
  $("#task-panel").classList.remove("hidden");$("#activity-panel").classList.add("hidden");$("#task-title").textContent=item.title;$("#task-objective").textContent=item.objective||"";$("#task-status").textContent=statusLabel(item.status);$("#task-status").className="status-pill "+item.status;
  const order=["intake","requirements_extracted","proposal_prepared","approved_pending_delivery","provider_accepted","completed"],stage=item.currentState?.stage||"intake",index=Math.max(0,order.indexOf(stage));
  $("#task-progress").innerHTML=order.slice(0,5).map((s,i)=>'<span class="progress-step '+(i<index?"done":i===index?"current":"")+'" title="'+esc(s.replaceAll("_"," "))+'"></span>').join("");
  const ops=item.operations||[];
  $("#operations-list").innerHTML=ops.length?ops.map(op=>'<div class="operation-row"><span class="operation-mark '+(op.state==="failed"?"failed":"")+'">'+(op.state==="failed"?"!":"✓")+'</span><div><strong>'+esc(op.workerId.replaceAll("_"," "))+'</strong><small>'+esc(op.state)+' · '+esc(when(op.finishedAt||op.startedAt))+'</small>'+(op.error?'<small>'+esc(op.error)+'</small>':'')+'</div></div>').join(""):'<p class="empty-note">Waiting for the runtime to execute this responsibility.</p>';
  const findings=[],x=item.extraction;
  if(x){findings.push('<p class="finding"><strong>'+x.requirements.length+'</strong> source-grounded requirements extracted.</p>');findings.push('<p class="finding"><strong>Missing information:</strong> '+esc(x.missingInformation.join("; ")||"No missing fields detected by intake checks.")+'</p>');findings.push('<p class="finding"><strong>Analysis:</strong> '+esc(item.inferenceEngine||x.engine||"Vishn deterministic requirement engine")+'</p>');}
  if(item.verification){findings.push('<p class="finding"><strong>Verification:</strong> '+(item.verification.passed?"Passed":"Needs correction")+'</p>');findings.push(...item.verification.checks.map(c=>'<p class="finding">'+(c.passed?"✓":"!")+' '+esc(c.id)+': '+esc(c.detail)+'</p>'));}
  if(item.currentState?.blocker)findings.push('<p class="finding"><strong>Blocker:</strong> '+esc(item.currentState.blocker)+'</p>');
  $("#task-findings").innerHTML=findings.join("")||'<p class="empty-note">Evidence and findings will appear as work progresses.</p>';
  const proposal=assets.find(a=>a.type==="proposal_draft");$("#asset-section").classList.toggle("hidden",!proposal);
  if(proposal)$("#asset-content").innerHTML='<div class="asset-actions"><a class="action-link" href="/api/responsibilities/'+encodeURIComponent(item.id)+'/export/proposal.html">Download document</a><a class="action-link" href="/api/responsibilities/'+encodeURIComponent(item.id)+'/export/requirements.csv">Requirements CSV</a></div><pre class="asset-content">'+esc(proposal.content)+'</pre>';
  const approval=$("#approval-section");
  if(item.status==="awaiting_approval"){
    approval.innerHTML='<div class="section-kicker">HUMAN CONTROL</div><h3>Approve external delivery</h3><p class="finding">Vishn Operations has prepared and checked a proposal. It will not send anything without approval of the exact document and recipient.</p><form class="approval-form" id="approval-form"><label>Recipient email<input name="recipient" type="email" placeholder="client@example.com" required></label><button type="submit">Approve this version</button></form>';
    $("#approval-form").addEventListener("submit",async event=>{event.preventDefault();try{await api("/api/responsibilities/"+item.id+"/approve",{method:"POST",body:JSON.stringify({recipient:new FormData(event.currentTarget).get("recipient")})});message("assistant","Approval recorded. No email has been sent. Delivery remains a separate action.");await openTask(item.id);}catch(error){message("assistant",error.message);}});
  }else if(item.approval&&!item.delivery){
    approval.innerHTML='<div class="section-kicker">APPROVED EXTERNAL ACTION</div><h3>Send approved proposal</h3><p class="finding">The proposal version and recipient were approved. Sending is still a separate action.</p><button class="action-button" id="deliver-approved">Send approved proposal</button>';
    $("#deliver-approved").addEventListener("click",async()=>{try{const result=await api("/api/responsibilities/"+item.id+"/deliver",{method:"POST",body:"{}"});message("assistant",result.message);await openTask(item.id);}catch(error){message("assistant",error.message);}});
  }else if(item.status==="blocked"){
    approval.innerHTML='<div class="section-kicker">NEXT STEP</div><h3>Resolve missing business information</h3><p class="finding">Provide confirmed details. Vishn Operations will rebuild and verify the proposal without inventing commercial terms.</p><form class="revision-form" id="revision-form"><label>Business name<input name="name" value="'+esc(item.input?.businessProfile?.name||"")+'"></label><label>Services you can provide<input name="services" value="'+esc(item.input?.businessProfile?.services||"")+'"></label><label>Approved pricing<input name="approvedPricing" value="'+esc(item.input?.businessProfile?.approvedPricing||"")+'"></label><label>Confirmed delivery schedule<input name="deliveryCapacity" value="'+esc(item.input?.businessProfile?.deliveryCapacity||"")+'"></label><button type="submit">Update and rebuild proposal</button></form>';
    $("#revision-form").addEventListener("submit",async event=>{event.preventDefault();const data=Object.fromEntries(new FormData(event.currentTarget));try{await api("/api/responsibilities/"+item.id+"/revise",{method:"POST",body:JSON.stringify({businessProfile:data})});message("assistant","Confirmed business information saved. Vishn Operations is rebuilding and rechecking the proposal.");await openTask(item.id);}catch(error){message("assistant",error.message);}});
  }else approval.innerHTML="";
}
async function openTask(id){selectedId=id;const d=await api("/api/responsibilities/"+encodeURIComponent(id));renderTask(d.responsibility,d.assets||[]);await refreshRecent();$("#conversation").scrollTop=$("#conversation").scrollHeight;}
async function showActivity(){
  setMode("work");$("#welcome").classList.add("hidden");$("#task-panel").classList.add("hidden");$("#activity-panel").classList.remove("hidden");
  $("#activity-panel").querySelector("h2").textContent="Recent activity";
  const d=await api("/api/activity");
  $("#activity-list").innerHTML=(d.activity||[]).length?d.activity.slice(0,60).map(e=>'<div class="activity-row"><strong>'+esc(e.type.replaceAll("_"," "))+'</strong><small>'+esc(e.responsibilityTitle||"Workspace")+' · '+esc(when(e.at))+'</small><p>'+esc(JSON.stringify(e.details||{}))+'</p></div>').join(""):'<p class="empty-note">No operational events have been recorded.</p>';
}
async function showWork(){
  setMode("work");$("#welcome").classList.add("hidden");$("#task-panel").classList.add("hidden");$("#activity-panel").classList.remove("hidden");
  $("#activity-panel").querySelector("h2").textContent="Work";
  const d=await api("/api/responsibilities"),items=d.responsibilities||[];
  const counts=Object.fromEntries(["active","blocked","awaiting_approval","completed","failed"].map(s=>[s,items.filter(x=>x.status===s).length]));
  const summary='<div class="work-summary">'+["active","blocked","awaiting_approval","completed"].map(s=>'<div><strong>'+counts[s]+'</strong><span>'+s.replaceAll("_"," ")+'</span></div>').join("")+'</div>';
  const cards=items.length?items.slice(0,40).map(item=>'<button class="work-item" type="button" data-work-id="'+esc(item.id)+'"><span class="work-item-main"><strong>'+esc(item.title)+'</strong><small>'+esc(item.objective||item.currentState?.stage||"Operational responsibility")+'</small></span><span class="work-item-status '+esc(item.status)+'">'+esc(statusLabel(item.status))+'</span><span class="work-item-date">'+esc(when(item.updatedAt||item.createdAt))+'</span></button>').join(""):'<div class="work-empty"><strong>No work has been recorded.</strong><p>Create a proposal or start a supported operational review. Work created here will appear in this list.</p><button type="button" id="work-create">Create a proposal</button></div>';
  $("#activity-list").innerHTML=summary+'<div class="work-list">'+cards+'</div>';
  document.querySelectorAll("[data-work-id]").forEach(node=>node.addEventListener("click",()=>openTask(node.dataset.workId)));
  $("#work-create")?.addEventListener("click",startCreate);
}
async function reviewWorkspace(){
  const [s,i]=await Promise.all([api("/api/reports/summary"),api("/api/intelligence/review",{method:"POST",body:"{}"})]),c=s.counts;
  message("assistant","Workspace review: "+s.totalResponsibilities+" responsibilities recorded; "+c.active+" active, "+c.awaiting_approval+" awaiting approval, "+c.blocked+" blocked and "+c.completed+" completed. Vishn intelligence selected "+(i.review?.decision?.selected?.length??0)+" priority signals. Prioritisation does not itself resolve blocked work.");
  await showActivity();
}
async function submitPrompt(raw){
  const prompt=raw.trim();if(!prompt||busy)return;message("user",prompt);$("#prompt").value="";$("#prompt").style.height="auto";setBusy(true);
  try{
    if(activeMode==="search"){
      const d=await api("/api/responsibilities"),q=prompt.toLowerCase();
      const matches=(d.responsibilities||[]).filter(item=>[item.title,item.status,item.objective,item.currentState?.blocker].join(" ").toLowerCase().includes(q));
      const answer=matches.length?matches.slice(0,12).map(item=>item.title+" · "+statusLabel(item.status)+(item.currentState?.blocker?" · "+item.currentState.blocker:"")).join("\n\n"):"No recorded work matched that search.";
      message("assistant",answer);return;
    }
    if(/\b(receivable|invoice|payment reconciliation|unmatched payment|overdue balance|outstanding balance|accounts receivable)\b/i.test(prompt)){
      const d=await api("/api/intelligence/respond",{method:"POST",body:JSON.stringify({message:prompt})});
      showVishnReply(d.reply);
      if(d.reply.intent==="receivables_unavailable") $("#source-dock").classList.add("open");
      return;
    }
    if(/\b(review (?:the )?(?:workspace|operations|responsibilities)|run (?:an )?operational review|identify .*blocked)\b/i.test(prompt)){await reviewWorkspace();return;}
    const asksForProposal=activeMode==="create" || (/\b(prepare|create|draft|build|make|generate|write|produce|i need|we need|please)\b/i.test(prompt) && /\b(proposal|quote|estimate|client request|website|redesign|scope of work)\b/i.test(prompt));
    if(!asksForProposal){
      const d=await api("/api/intelligence/respond",{method:"POST",body:JSON.stringify({message:prompt})});
      showVishnReply(d.reply);
      return;
    }
    const d=await api("/api/responsibilities",{method:"POST",body:JSON.stringify({title:"Client proposal · "+prompt.slice(0,54),clientName:"",clientRequest:prompt,businessProfile:{}})});
    selectedId=d.responsibility.id;setMode("chat");message("assistant","Responsibility recorded. The autonomous runtime is analysing the request, preparing a working proposal and checking it against the available evidence.");await refreshRecent();await openTask(selectedId);watchTask(selectedId);
  }catch(error){message("assistant",error.message);}finally{setBusy(false);}
}
function watchTask(id){if(refreshHandle)clearInterval(refreshHandle);let n=0;refreshHandle=setInterval(async()=>{n++;try{await openTask(id);}catch{}if(n>=7){clearInterval(refreshHandle);refreshHandle=null;}},2000);}
function setMode(mode){
  activeMode=mode;
  document.querySelectorAll("[data-mode]").forEach(node=>node.classList.toggle("selected",node.dataset.mode===mode));
  const labels={chat:"Chat",create:"Create",upload:"Upload records",work:"Work",search:"Search"};
  const context=$("#header-context");if(context)context.textContent=labels[mode]||"Chat";
}
function newTask(){
  selectedId=null;if(refreshHandle){clearInterval(refreshHandle);refreshHandle=null;}$("#task-panel").classList.add("hidden");$("#activity-panel").classList.add("hidden");$("#investigate-panel").classList.add("hidden");$("#messages").innerHTML="";$("#welcome").classList.remove("hidden");$("#source-dock").classList.remove("open");setMode("chat");$("#prompt").placeholder="Ask about a business operation, or describe a proposal to draft…";$("#prompt").value="";refreshRecent().catch(()=>{});$("#prompt").focus();
}
function startCreate(){
  newTask();setMode("create");
  $("#prompt").placeholder="Describe the client request and the proposal you need…";
  $("#prompt").value="Prepare a draft business proposal for the following request: ";
  $("#prompt").focus();$("#prompt").setSelectionRange($("#prompt").value.length,$("#prompt").value.length);
}
function openUpload(){
  setMode("upload");$("#source-dock").classList.add("open");$("#prompt").placeholder="Ask a question about your uploaded synthetic records…";
}
async function openWork(){
  setMode("work");await showWork();
}
$("#composer").addEventListener("submit",e=>{e.preventDefault();submitPrompt($("#prompt").value);});
$("#prompt").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();$("#composer").requestSubmit();}});
$("#prompt").addEventListener("input",()=>{$("#prompt").style.height="auto";$("#prompt").style.height=Math.min($("#prompt").scrollHeight,140)+"px";});
$("#new-task").addEventListener("click",newTask);
$("#chat-link")?.addEventListener("click",newTask);
$("#create-link")?.addEventListener("click",startCreate);
$("#upload-link")?.addEventListener("click",openUpload);
$("#work-link")?.addEventListener("click",()=>openWork().catch(e=>message("assistant",e.message)));
$("#activity-link").addEventListener("click",()=>showActivity().catch(e=>message("assistant",e.message)));
$("#workspace-link").addEventListener("click",()=>showWork().catch(e=>message("assistant",e.message)));
$("#refresh-link").addEventListener("click",()=>Promise.all([refreshRecent(),refreshRuntime()]));
$("#open-sidebar").addEventListener("click",()=>$("#sidebar").classList.add("open"));$("#close-sidebar").addEventListener("click",()=>$("#sidebar").classList.remove("open"));$("#sidebar-collapse").addEventListener("click",()=>$("#sidebar").classList.toggle("collapsed"));$("#search-link").addEventListener("click",()=>{setMode("search");$("#prompt").placeholder="Search recorded work by title, status or blocker…";$("#prompt").focus();});
document.querySelectorAll(".suggestion").forEach(b=>b.addEventListener("click",()=>submitPrompt(b.dataset.prompt)));
$("#attach-button").addEventListener("click",()=>{setMode("upload");$("#source-dock").classList.toggle("open");});
$("#close-sources")?.addEventListener("click",()=>$("#source-dock").classList.remove("open"));
document.addEventListener("keydown",e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();newTask();}});
refreshRecent().catch(e=>message("assistant",e.message));refreshRuntime();
