const ALLOWED_ORIGIN = "https://kumailabbas007.github.io";
const PRICE_URL = "https://xaus.com/api/v1/spot?compact=1";
const FIREBASE_API_KEY = "AIzaSyByGI6THlwazGGLIKmi_vxEMFbuE1rlSqE";
const MAX_PRICE_AGE_SECONDS = 180;
const MAX_ALERTS_PER_DEVICE = 20;
const ALLOWED_EXPIRY = new Set(["Until deleted", "24 hours", "7 days"]);
const LEGACY_PREFIX = "device-alerts:";
const USER_PREFIX = "user-alerts:";\nconst NOTIFY_PREFIX = "user-notify:";

function corsHeaders(){return {"Access-Control-Allow-Origin":ALLOWED_ORIGIN,"Access-Control-Allow-Headers":"Content-Type, Authorization","Access-Control-Allow-Methods":"GET, POST, DELETE, OPTIONS","Access-Control-Max-Age":"86400","Vary":"Origin"};}
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8",...corsHeaders()}});}
function expiryTime(expiry,now){if(expiry==="24 hours")return now+86400000;if(expiry==="7 days")return now+604800000;return null;}
function validTopic(t){return typeof t==="string"&&/^[a-zA-Z0-9_-]{8,64}$/.test(t);}
function clean(alerts){const now=Date.now();return Array.isArray(alerts)?alerts.filter(a=>a&&typeof a.id==="string"&&(!a.expiresAt||now<a.expiresAt)):[];}
async function read(env,key){return clean(await env.ALERTS_KV.get(key,"json"));}
async function write(env,key,alerts){if(alerts.length)await env.ALERTS_KV.put(key,JSON.stringify(alerts));else await env.ALERTS_KV.delete(key);}

// Verify every Firebase ID token with Firebase Identity Toolkit before using its UID.
async function verifyUser(request){
  const raw=request.headers.get("Authorization")||"";
  const match=raw.trim().match(/^Bearer\s+(.+)$/i);
  if(!match)return null;
  const idToken=match[1].trim();
  if(idToken.length<100||idToken.length>8192)return null;
  try{
    const response=await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key="+FIREBASE_API_KEY,{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({idToken})
    });
    if(!response.ok)return null;
    const data=await response.json(),user=data?.users?.[0];
    if(!user||typeof user.localId!=="string"||!user.localId||user.emailVerified!==true)return null;
    return {uid:user.localId,email:user.email||""};
  }catch(e){console.log("Firebase token verification failed:",e?.message||e);return null;}
}

async function getFreshPrice(){
  const r=await fetch(PRICE_URL,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error("Price feed HTTP "+r.status);
  const d=await r.json(),p=Number(d?.spot_usd_oz),s=d?.data_state,a=Number(s?.age_seconds),ts=Date.parse(d?.updated_at||""),age=(Date.now()-ts)/1000;
  if(!Number.isFinite(p)||p<=0||s?.status!=="fresh"||!Number.isFinite(a)||a<0||a>MAX_PRICE_AGE_SECONDS||!Number.isFinite(ts)||age< -30||age>MAX_PRICE_AGE_SECONDS)throw Error("Price quote is stale or invalid");
  return {price:p,updatedAt:d.updated_at};
}
async function sendNtfy(topic,title,message){
  const r=await fetch("https://ntfy.sh/"+encodeURIComponent(topic),{method:"POST",headers:{"Title":title,"Priority":"high","Tags":"chart_with_upwards_trend"},body:message,signal:AbortSignal.timeout(12000)});
  if(!r.ok){const retry=Number(r.headers.get("Retry-After"));const detail=await r.text().catch(()=>"");const e=Error("ntfy HTTP "+r.status+(Number.isFinite(retry)&&retry>0?"; retry after "+retry+" seconds":"")+(detail?"; "+detail.slice(0,180):""));e.status=r.status;e.retryAfterSeconds=Number.isFinite(retry)&&retry>0?retry:null;throw e;}
  return true;
}

export default {async fetch(request,env){
  const url=new URL(request.url),origin=request.headers.get("Origin")||"";
  if(request.method==="OPTIONS")return origin===ALLOWED_ORIGIN?new Response(null,{status:204,headers:corsHeaders()}):new Response(null,{status:403});
  if(url.pathname==="/health"&&request.method==="GET")return json({status:"online",service:"NGR Gold Alerts",kvConfigured:Boolean(env.ALERTS_KV),auth:"firebase-id-token",monitorIntervalSeconds:60,storageMode:"firebase-uid-array-v1",build:"ngr-pro-full-suite-2026-11-27"});
  if(origin!==ALLOWED_ORIGIN)return json({error:"Origin not allowed"},403);
  if(!env.ALERTS_KV)return json({error:"Storage unavailable"},503);

  const user=await verifyUser(request);
  if(!user)return json({error:"Authentication required. Sign in with a verified Firebase account."},401);
  const key=USER_PREFIX+user.uid;

  if(url.pathname==="/ai-coach"&&request.method==="POST"){
    if(!env.GEMINI_API_KEY)return json({error:"AI provider not configured",detail:"ZYRO AI is not configured yet. Add GEMINI_API_KEY as a Cloudflare Worker secret."},503);
    try{
      const raw=await request.text();if(raw.length>5000)return json({error:"Question too large"},413);
      let body;try{body=JSON.parse(raw);}catch{return json({error:"Invalid JSON"},400);}
      const message=typeof body?.message==="string"?body.message.trim():"";
      if(!message||message.length>2000)return json({error:"Enter a question up to 2,000 characters."},400);
      const rateKey="ai-rate:"+user.uid,now=Date.now();let rate={start:now,count:0};
      try{rate=await env.ALERTS_KV.get(rateKey,"json")||rate;}catch{}
      if(now-Number(rate.start)>600000)rate={start:now,count:0};
      if(Number(rate.count)>=8)return json({error:"AI rate limit reached",detail:"Please wait a few minutes before asking ZYRO again."},429);
      rate.count=Number(rate.count||0)+1;await env.ALERTS_KV.put(rateKey,JSON.stringify(rate),{expirationTtl:600});
      const prompt="You are ZYRO, a careful educational gold-trading coach inside NGR TRADES PRO. Explain concepts clearly for a beginner. Focus on XAU/USD education, technical analysis concepts, risk management, trading psychology and journal review. Never claim to know live market prices or current news unless the user supplies them. Do not give personalized financial advice, guaranteed predictions, or instructions to buy/sell now. Encourage position sizing, stop-loss planning, independent verification and demo practice. If asked for a signal, explain why a single signal is unreliable and provide an educational checklist instead. Keep the response concise and structured. User question: "+message;
      const geminiPayload={systemInstruction:{parts:[{text:"You are ZYRO, an educational trading coach. You are not a financial adviser and must not issue guaranteed trade signals."}]},contents:[{role:"user",parts:[{text:prompt}]}],generationConfig:{temperature:0.4,maxOutputTokens:700}};
      // Keep each provider attempt bounded; retry the fallback on overload AND connection timeout.
      const models=["gemini-3.8-flash","gemini-3.6-flash"];
      let modelUsed=models[0],response,data={},lastFailure=null;
      for(let i=0;i<models.length;i++){
        modelUsed=models[i];
        try{
          response=await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+modelUsed+":generateContent?key="+encodeURIComponent(env.GEMINI_API_KEY),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(geminiPayload),signal:AbortSignal.timeout(20000)});
          data=await response.json().catch(()=>({}));
          if(response.status===503||response.status===429){
            console.log("Gemini model temporarily unavailable:",modelUsed,response.status);
            if(i<models.length-1)continue;
          }
          break;
        }catch(err){
          lastFailure=err;
          console.log("Gemini attempt failed:",modelUsed,String(err?.name||"Error"));
          if(i<models.length-1&&(err?.name==="TimeoutError"||err?.name==="AbortError"))continue;
          throw err;
        }
      }
      if(!response.ok){
        const googleError=data?.error||{};
        const googleStatus=String(googleError.status||"UNKNOWN").slice(0,60);
        const googleMessage=String(googleError.message||"No error message returned").replace(/[\\r\\n]+/g," ").slice(0,240);
        console.log("Gemini request failed:",JSON.stringify({httpStatus:response.status,status:googleStatus,message:googleMessage}));
        const diagnostic=String(googleError.message||"No error message returned").replace(/[\\r\\n]+/g," ").replace(/AIza[\\w-]{20,}/g,"[REDACTED]").slice(0,240);
        let detail="Gemini rejected the request (HTTP "+response.status+", "+googleStatus+"). Google detail: "+diagnostic;
        if(response.status===400||response.status===401)detail+=" Check API key validity, API enablement and key restrictions in Google AI Studio/Cloud.";
        else if(response.status===403)detail+=" Check project access, API restrictions and billing/eligibility in Google AI Studio/Cloud.";
        else if(response.status===404)detail+=" The configured Gemini model or API endpoint was not found.";
        else if(response.status===429)detail+=" The Gemini API quota or rate limit has been reached. Review usage limits.";
        return json({error:"AI provider request failed",detail,providerStatus:response.status,providerCode:googleStatus,providerMessage:diagnostic},502);
      }
      const answer=(data?.candidates?.[0]?.content?.parts||[]).map(p=>p.text||"").join("\n").trim();
      if(!answer)return json({error:"Empty AI response"},502);
      return json({success:true,answer});
    }catch(e){
      const errorName=String(e?.name||"Error").slice(0,60);
      const rawMessage=String(e?.message||"Unknown fetch failure");
      const safeMessage=rawMessage.replace(env.GEMINI_API_KEY||/\bAIza[\w-]{20,}\b/g,"[REDACTED]").replace(/[\r\n]+/g," ").slice(0,220);
      console.log("Gemini network/runtime failure:",JSON.stringify({name:errorName,message:safeMessage}));
      const detail=errorName==="TimeoutError"||errorName==="AbortError"?"The Gemini request timed out before a response arrived. Check Worker connectivity and retry.":"The Worker failed before Gemini returned an HTTP response ("+errorName+"). Check the Cloudflare Worker logs for the sanitized diagnostic.";
      return json({error:"AI service unavailable",detail,providerStage:"connection"},502);
    }
  }

  if(url.pathname==="/zyro-coach-v2"&&request.method==="POST"){
    if(!env.GEMINI_API_KEY)return json({error:"AI provider not configured"},503);
    try{
      const raw=await request.text();if(raw.length>5000)return json({error:"Question too large"},413);
      let body;try{body=JSON.parse(raw);}catch{return json({error:"Invalid JSON"},400);}
      const message=typeof body?.message==="string"?body.message.trim():"";
      if(!message||message.length>2000)return json({error:"Enter a question up to 2,000 characters."},400);
      const rateKey="zyro-v2-rate:"+user.uid,now=Date.now();let rate={start:now,count:0};
      try{rate=await env.ALERTS_KV.get(rateKey,"json")||rate;}catch{}
      if(now-Number(rate.start)>600000)rate={start:now,count:0};
      if(Number(rate.count)>=8)return json({error:"AI rate limit reached",detail:"Please wait a few minutes before asking ZYRO again."},429);
      rate.count=Number(rate.count||0)+1;await env.ALERTS_KV.put(rateKey,JSON.stringify(rate),{expirationTtl:600});
      const prompt="You are ZYRO, a careful educational gold-trading coach inside NGR TRADES PRO. Help beginner traders understand XAU/USD, technical analysis, market structure, indicators, trading psychology, journal review and risk management. Never claim to know live prices or current news unless supplied in the user's message. Do not give personalized financial advice, guaranteed predictions, or buy/sell-now instructions. Encourage position sizing, stop-loss planning, independent verification and demo practice. If asked for a signal, provide a learning checklist instead. Keep answers clear and reasonably concise. User question: "+message;
      const payload={systemInstruction:{parts:[{text:"You are ZYRO, an educational trading coach. Avoid financial promises or guaranteed signals."}]},contents:[{role:"user",parts:[{text:prompt}]}],generationConfig:{temperature:0.35,maxOutputTokens:800}};
      const models=["gemini-3.8-flash","gemini-3.5-flash-lite"];
      let response,data={},lastStatus=0,lastMsg="";
      for(let i=0;i<models.length;i++){
        try{
          response=await fetch("https://generativelanguage.googleapis.com/v1beta/models/"+models[i]+":generateContent?key="+encodeURIComponent(env.GEMINI_API_KEY),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(20000)});
          data=await response.json().catch(()=>({}));
          if(response.ok)break;
          lastStatus=response.status;lastMsg=String(data?.error?.message||"Provider rejected request").replace(/[\\r\\n]+/g," ").slice(0,220);
          console.log("ZYRO v2 model failure:",models[i],response.status,lastMsg);
          if((response.status===429||response.status===503)&&i<models.length-1)continue;
          return json({error:"ZYRO provider request failed",detail:"Gemini returned HTTP "+response.status+": "+lastMsg,providerModel:models[i]},502);
        }catch(err){
          lastStatus=0;lastMsg=String(err?.name||"Connection error");
          console.log("ZYRO v2 model connection failure:",models[i],lastMsg);
          if((err?.name==="TimeoutError"||err?.name==="AbortError")&&i<models.length-1)continue;
          return json({error:"ZYRO connection failed",detail:"The AI request failed before a provider response.",providerStage:"connection"},502);
        }
      }
      if(!response?.ok)return json({error:"AI provider unavailable",detail:lastMsg||"All configured models failed.",providerStatus:lastStatus},502);
      const answer=(data?.candidates?.[0]?.content?.parts||[]).map(p=>p.text||"").join("\\n").trim();
      if(!answer)return json({error:"Empty AI response",detail:"The provider returned no answer text."},502);
      return json({success:true,answer});
    }catch(e){const name=String(e?.name||"Error");console.log("ZYRO v2 connection error:",name,String(e?.message||"").slice(0,180));return json({error:"ZYRO connection failed",detail:name==="TimeoutError"||name==="AbortError"?"This AI request timed out. Please retry.":"The AI connection failed before a provider response.",providerStage:"connection"},502);}
  }

  // Move existing device-only alerts into the signed-in Firebase account once.
  if(url.pathname==="/claim-device"&&request.method==="POST"){
    try{
      const body=await request.json(),device=body?.deviceToken;
      if(typeof device!=="string"||!/^[a-f0-9]{64}$/i.test(device))return json({error:"Invalid legacy device token"},400);
      const legacyKey=LEGACY_PREFIX+device.toLowerCase();
      const legacy=await read(env,legacyKey),current=await read(env,key);
      const known=new Set(current.map(a=>a.id));
      const merged=[...current,...legacy.filter(a=>!known.has(a.id))].slice(0,MAX_ALERTS_PER_DEVICE);
      await write(env,key,merged);
      if(legacy.length)await env.ALERTS_KV.delete(legacyKey);
      return json({success:true,migrated:Math.min(legacy.length,Math.max(0,MAX_ALERTS_PER_DEVICE-current.length)),activeAlerts:merged.length});
    }catch(e){return json({error:"Could not migrate existing alerts",detail:String(e?.message||e)},503);}
  }

  if(url.pathname==="/test-notification"&&request.method==="POST"){
    const topic=await env.ALERTS_KV.get(NOTIFY_PREFIX+user.uid);if(!validTopic(topic))return json({error:"Notification route not initialized. Refresh the alert screen."},409);
    try{await request.json().catch(()=>({}));await sendNtfy(topic,"NGR TRADES PRO · Test notification","Success! Your NGR TRADES PRO notification route reached ntfy. Check that this message appears on your phone. This test does not verify future market alerts.");return json({success:true,acceptedByNtfy:true,message:"ntfy accepted the test notification"});}
    catch(e){const status=e?.status===429?429:502;return json({error:"Test notification failed",detail:String(e?.message||e),retryAfterSeconds:e?.retryAfterSeconds||null},status);}
  }
  if(url.pathname==="/notification-topic"&&request.method==="GET"){try{let topic=await env.ALERTS_KV.get(NOTIFY_PREFIX+user.uid);if(!topic){topic="ngr_"+Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,"0")).join("");await env.ALERTS_KV.put(NOTIFY_PREFIX+user.uid,topic);}const alerts=await read(env,key);if(alerts.some(a=>a.topic!==topic)){for(const a of alerts)a.topic=topic;await write(env,key,alerts);}return json({topic});}catch(e){return json({error:"Notification setup failed",detail:String(e?.message||e)},503);}}
  if(url.pathname==="/price"&&request.method==="GET"){try{return json(await getFreshPrice());}catch(e){return json({error:"Price feed unavailable",detail:String(e?.message||e)},503);}}
  if(url.pathname==="/alerts"&&request.method==="GET"){try{return json({alerts:await read(env,key)});}catch(e){return json({error:"Alert storage failed",detail:String(e?.message||e)},503);}}
  if(url.pathname==="/alerts"&&request.method==="POST"){
    try{
      if(!(request.headers.get("Content-Type")||"").toLowerCase().includes("application/json"))return json({error:"JSON required"},415);
      const raw=await request.text();if(raw.length>4096)return json({error:"Too large"},413);let b;try{b=JSON.parse(raw);}catch{return json({error:"Invalid JSON"},400);}
      const level=Number(b.level),condition=b.condition,expiry="Until deleted",topic=await env.ALERTS_KV.get(NOTIFY_PREFIX+user.uid),isPercent=condition==="percent_up"||condition==="percent_down";
      if(!Number.isFinite(level)||level<=0||level>1000000||condition!=="touch"||!validTopic(topic))return json({error:"Invalid target, movement, condition or topic"},400);
      const alerts=await read(env,key);if(alerts.length>=MAX_ALERTS_PER_DEVICE)return json({error:"Limit of 20 alerts per account"},429);
      const baselinePrice=null;
      const now=Date.now(),alert={id:crypto.randomUUID(),symbol:"XAUUSD",condition,level,baselinePrice,topic,lastObservedPrice:(await getFreshPrice()).price,createdAt:now,expiry,expiresAt:expiryTime(expiry,now)};
      alerts.push(alert);await env.ALERTS_KV.put(key,JSON.stringify(alerts));return json({success:true,alert},201);
    }catch(e){console.log("Alert create error:",e?.message||e);return json({error:"Alert storage failed",detail:String(e?.message||e)},503);}
  }
  if(url.pathname==="/alerts"&&request.method==="DELETE"){
    try{const id=url.searchParams.get("id");if(!id||!/^[a-f0-9-]{36}$/i.test(id))return json({error:"Invalid ID"},400);const alerts=await read(env,key);await write(env,key,alerts.filter(a=>a.id!==id));return json({success:true});}
    catch(e){return json({error:"Alert storage failed",detail:String(e?.message||e)},503);}
  }
  return json({error:"Not found"},404);
},async scheduled(controller,env,ctx){ctx.waitUntil(checkAlerts(env));}};

async function checkAlerts(env){
  if(!env.ALERTS_KV)return;
  try{
    for(const prefix of [USER_PREFIX,LEGACY_PREFIX]){
      let page=await env.ALERTS_KV.list({prefix,limit:100});
      let cursor=page.list_complete?undefined:page.cursor;
      while(true){
        for(const k of page.keys){
          const alerts=await read(env,k.name);
          if(!alerts.length){await env.ALERTS_KV.delete(k.name);continue;}
          let market;
          try{market=await getFreshPrice();}catch(err){console.log("Monitor price unavailable; leaving alerts untouched:",err?.message||err);continue;}
          const keep=[];let changed=false;
          for(const a of alerts){
            if(a.retryAfterAt&&Date.now()<a.retryAfterAt){keep.push(a);continue;}
            const level=Number(a.level),prev=Number(a.lastObservedPrice);
            let hit=false,targetText="";
            if(a.condition==="touch"){
              hit=market.price===level||(Number.isFinite(prev)&&prev<level&&market.price>=level)||(Number.isFinite(prev)&&prev>level&&market.price<=level);
              targetText="Gold crossed your target $"+level.toFixed(2)+".";
            }else if(a.condition==="above"){hit=market.price>=level;targetText="Target at or above $"+level.toFixed(2);}
            else if(a.condition==="below"){hit=market.price<=level;targetText="Target at or below $"+level.toFixed(2);}
            else{
              const baseline=Number(a.baselinePrice),move=baseline>0?((market.price-baseline)/baseline)*100:0;
              hit=a.condition==="percent_up"?move>=Number(a.level):move<=-Number(a.level);
              targetText=(a.condition==="percent_up"?"Rise ":"Fall ")+Number(a.level).toFixed(2)+"% from baseline $"+baseline.toFixed(2)+" (current move "+(move>=0?"+":"")+move.toFixed(2)+"%).";
            }
            if(!hit){
              if(a.condition==="touch")a.lastObservedPrice=market.price;
              keep.push(a);changed=true;continue;
            }
            const msg=["NGR TRADES PRO | XAU/USD",targetText,"Observed spot price: $"+market.price.toFixed(2),"Price timestamp: "+market.updatedAt,"Indicative spot price; broker prices may differ. Verify before acting."].join("\\n");
            try{
              await sendNtfy(a.topic,"NGR Gold Price Alert",msg);
              changed=true;console.log("ntfy accepted alert:",a.id);
            }catch(e){
              if(e?.status===429)a.retryAfterAt=Date.now()+((e.retryAfterSeconds||900)*1000);
              keep.push(a);changed=true;console.log("Alert delivery failed; retained for retry:",a.id,e?.message||e);
            }
          }
          if(changed||keep.length!==alerts.length)await write(env,k.name,keep);
        }
        if(!cursor)break;
        page=await env.ALERTS_KV.list({prefix,cursor,limit:100});
        cursor=page.list_complete?undefined:page.cursor;
      }
    }
  }catch(e){console.log("Scheduled alert check failed:",e?.message||e);}
}