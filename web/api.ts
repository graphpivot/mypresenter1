export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${path}`, { credentials:'same-origin', ...options, headers: { ...(options.body instanceof FormData ? {} : {'Content-Type':'application/json'}), ...options.headers } });
  const data = await response.json();
  if(!response.ok)throw new Error(data.error + (data.details ? ' '+data.details.join(' ') : ''));
  return data;
}
export const post = <T = any>(path:string, data:unknown = {}) => api<T>(path,{method:'POST',body:JSON.stringify(data)});
