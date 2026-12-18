# ECHO-SCRIBE

## ECHO CONNECT live visitors (Hinglish)

Counter sirf public `/mentorship` page par chalta hai. Yeh existing Supabase Realtime Presence use karta hai; Firebase ya koi naya backend nahi. Har tab ke liye alag anonymous, memory-only Supabase Auth session aur random tab key banti hai. Presence state mein sirf `{ active: true }` hota hai. Supabase disconnect par presence hata deta hai; page navigation/unmount par client `untrack` bhi karta hai. Backend/config/auth fail ho to badge render nahi hota.

### Setup

1. Supabase Dashboard → **Authentication → Sign In / Providers** mein **Anonymous Sign-Ins** enable karo. Supabase ki anonymous sign-in rate limit abuse ko limit karti hai. Existing normal sign-in session browser storage mein change nahi hota.
2. Supabase Dashboard → **SQL Editor** mein `supabase/migrations/20261219121500_echo_connect_presence_authorization.sql` ka poora SQL run karo. Isse private `echo-connect:live-visitors` topic par sirf Presence read/track permissions milti hain, woh bhi anonymous Auth JWTs ke liye; kisi table ya customer profile mein visitor rows nahi bante.
3. `.env.local` mein existing variables set karo (same Supabase project):

   ```env
   VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```

   Publishable key browser mein rehne ke liye hi hoti hai; secret/service-role key kabhi yahan mat rakho. `.env.example` sirf placeholders dikhata hai.
4. Vercel Dashboard → project **Settings → Environment Variables** mein dono `VITE_` values **Production** (aur local testing ke liye **Preview**) ke liye set/check karo. Existing deployment flow se code deploy karo ya **Deployments → Redeploy** chalao; local smoke ke liye `npm run dev` use karo. Normal signed-in app page `/app/mentorship` existing session-based mentorship workspace hi rehta hai; public visitor badge us par load nahi hota.
5. Do alag browser tabs mein `https://echoscribe.shop/mentorship` kholo. Dono badge par count 2 aana chahiye. Ek tab close karo; dusre par count 1 hona chahiye. Offline par badge chhupega; reconnect par Presence dobara join karke current count dikhaegi. Supabase connection cleanup hard tab-close/network-loss ke baad bhi stale Presence entries hata deta hai.

> Supabase Realtime Presence RLS channel topic, message type aur JWT ke basis par authorization karti hai; woh incoming Presence payload ko SQL se validate karne ka hook nahi deti. App sirf `{ active: true }` publish karta hai aur badge count mein exact isi shape ki entries ginta hai. Realtime key har tab ke liye random UUID hai; email, naam, IP ya cookies app ke Presence payload mein nahi bheje jate. Supabase Auth ek random anonymous UUID record `auth.users` mein banata hai (bina email/phone/name); memory-only client ki wajah se woh browser session save nahi hoti. Presence disconnect par clear hoti hai, lekin Auth user row auto-delete nahi hoti. Purane anonymous Auth users ko cleanup karne se pehle confirm karo ki project mein doosra anonymous sign-in flow use nahi hota; uske baad Supabase ke documented cleanup query ko scheduled job bana sakte ho.
