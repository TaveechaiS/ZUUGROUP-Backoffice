import {readWithConnectionRetry} from '@/server/db/prisma';
import {BOOK_WAREHOUSE_CODE,BOOK_WAREHOUSE_NAME,isBookScope} from '@/config/project-scope';
export const dynamic='force-dynamic';
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){const{id}=await params;if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))return Response.json({error:{message:'ID ไม่ถูกต้อง'}},{status:400});try{const found=await readWithConnectionRetry(db=>db.warehouse.findUnique({where:{id},select:{id:true,code:true,name:true}}));
// PROJECT_SCOPE=book (TASK-318): other warehouses are not found.
const data=!isBookScope()?found:found?.code===BOOK_WAREHOUSE_CODE?{...found,name:BOOK_WAREHOUSE_NAME}:null;return Response.json(data?{data}:{error:{message:'ไม่พบคลัง'}},{status:data?200:404,headers:{'Cache-Control':'no-store'}});}catch{return Response.json({error:{message:'โหลดคลังไม่สำเร็จ'}},{status:503});}}
