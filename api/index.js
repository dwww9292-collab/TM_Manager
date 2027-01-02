// Vercel이 부르는 입구입니다. /api/... 요청은 모두 여기로 옵니다. (vercel.json 참고)
import { hostedHandler } from '../server/hosted.js';
export default hostedHandler(process.env);
