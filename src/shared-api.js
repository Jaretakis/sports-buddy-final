export function createSharedApi(baseUrl,fetcher=fetch){
  let authorization=null;
  return {
    connect(username,password){
      if(!username||username.includes(':')||!password)throw Error('Enter a username and password.');
      const bytes=new TextEncoder().encode(`${username}:${password}`);
      authorization='Basic '+btoa(String.fromCharCode(...bytes));
    },
    disconnect(){authorization=null;},
    async request(path,{method='GET',body}={}){
      if(!authorization)throw Error('Connect before accessing saved brackets.');
      const response=await fetcher(baseUrl.replace(/\/$/,'')+path,{
        method,cache:'no-store',headers:{Authorization:authorization,...(body?{'Content-Type':'application/json'}:{})},
        ...(body?{body:JSON.stringify(body)}:{})
      });
      const result=await response.json();
      if(!response.ok){if(response.status===401)authorization=null;throw Error(result.error?.message??'The request failed.');}
      return result;
    }
  };
}
