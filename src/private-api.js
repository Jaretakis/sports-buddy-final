export function createPrivateApi(baseUrl,getSession,fetcher=fetch){
  return {
    async request(path,{method='GET',body}={}){
      const session=await getSession();
      if(!session?.access_token)throw Object.assign(Error('Sign in with Google to save and reopen brackets.'),{status:401});
      const response=await fetcher(baseUrl.replace(/\/$/,'')+path,{
        method,cache:'no-store',headers:{Authorization:'Bearer '+session.access_token,...(body?{'Content-Type':'application/json'}:{})},
        ...(body?{body:JSON.stringify(body)}:{})
      });
      const data=await response.json();
      if(!response.ok)throw Object.assign(Error(data.error?.message??'The request failed. Please try again.'),{status:response.status});
      return data;
    }
  };
}
