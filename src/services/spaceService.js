import { API_BASE_URL } from "../config/api";
import { getAuthToken, invalidateRejectedSession } from "./authService";
async function request(path, options={}) { const token=getAuthToken(); const response=await fetch(`${API_BASE_URL}${path}`,{...options,headers:{"Content-Type":"application/json",...(token?{Authorization:`Bearer ${token}`} : {}),...(options.headers||{})}}); const data=await response.json().catch(()=>null); if(response.status===401) invalidateRejectedSession(token); if(!response.ok||data?.ok===false) throw new Error(data?.message||"ارتباط با سرور فضاجو ناموفق بود."); return data; }
function changed(){ window.dispatchEvent(new Event("fazajoo:spaces-changed")); }
export async function getSpaces({signal,smart = false} = {}) {
  const data = await request(smart ? "/spaces?discovery=smart" : "/spaces",{signal,cache:"no-store"});
  if (data?.ok !== true || !Array.isArray(data.spaces) || data.spaces.some(row => !row?.id))
    throw new Error("Invalid catalogue response");
  return data.spaces;
}
export async function getMySpaces(){ return (await request("/spaces/mine")).spaces||[]; }
export async function getSpace(id, options={}){ return (await request(`/spaces/${encodeURIComponent(id)}`,{cache:options.cache})).space; }
export async function getSpaceForEdit(id){ return (await request(`/spaces/${encodeURIComponent(id)}/edit`,{cache:"no-store"})).space; }
export async function getSpaceContact(id){ return (await request(`/spaces/${id}/contact`,{cache:"no-store"})).phone||""; }
export async function createSpace(payload){ const d=await request("/spaces",{method:"POST",body:JSON.stringify(payload)}); changed(); return d.space; }
export async function updateSpace(id,payload){ const d=await request(`/spaces/${id}`,{method:"PATCH",body:JSON.stringify(payload)}); changed(); return d.space; }
export async function deleteSpace(id){ const d=await request(`/spaces/${id}`,{method:"DELETE"}); changed(); return d; }
