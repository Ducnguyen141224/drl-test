import {app} from '@azure/functions';
import {createRelay} from './relay.mjs';
const handler=createRelay({secret:process.env.IUH_RELAY_SECRET});
app.http('iuh',{route:'iuh',methods:['POST'],authLevel:'function',handler});
