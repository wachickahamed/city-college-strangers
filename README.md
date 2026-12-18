# City College Strangers

Govt City College, Chattogram er jonno random stranger chat. Text only, signup nai, Bangla + English.

## Ki ki ache
- Random match diye 1-to-1 chat (kono login nai)
- Chat server e save hoy na, dujon beriye gele memory theke muche jai
- Report (spam, bot, abuse, underage) ar Block
- 3 jon alada manush report korle auto 2 ghonta ban
- Admin page: `/admin` (shudhu tumi dekhbe, password diye)
- 18+ checkbox ar rules page e deya ache
- Message e 500 character limit, ar tara tari message pathale slow down

## Nijer computer e chalano (test korar jonno)
1. Node.js install koro (nodejs.org, LTS version)
2. Ei folder e terminal kholo, tarpor:
   ```
   npm install
   ADMIN_PASSWORD=tomar-secret-password npm start
   ```
   (Windows CMD e: `set ADMIN_PASSWORD=tomar-secret-password` likhe tarpor `npm start`)
3. Browser e kholo: http://localhost:3000
4. Admin: http://localhost:3000/admin
5. Ekta phone ar ekta laptop (same wifi) theke duita tab khule Start chat dile match hobe.

## Free te internet e dewa (Render)
1. GitHub e account kholo ar ei folder ta ekta notun repo te upload koro (`node_modules` upload korba na).
2. render.com e GitHub diye login koro, New > Web Service, tomar repo select koro.
3. Settings:
   - Runtime: Node
   - Build command: `npm install`
   - Start command: `npm start`
   - Plan: Free
4. Environment Variables e add koro: `ADMIN_PASSWORD` = tomar ekta lomba secret password.
5. Deploy dile ekta link pabe (jemon `https://something.onrender.com`). Oi link college er friend der pathao.

Dhoro Render er free plan e:
- Kichu somoy keu na ashle site ghumiye jai, prothom visit e 30-60 second lagte pare.
- Server restart/redeploy hole report ar ban er list muche jete pare (chat to kokhonoi save hoy na).
Free plan er niyom bodle jete pare, tai deploy korar age Render er pricing page ekbar dekhe nio.

## Nijer moto kora
- College er nam/likha: `public/index.html` (title, "City College Strangers")
- Rang: `public/style.css` er ekdom upore `:root`
- Message er limit, auto-ban er shonkha: `server.js` er upore (`MAX_LEN`, `AUTO_BAN_REPORTERS`, `AUTO_BAN_HOURS`)

## Test chalano
```
npm test
```

## Gurutwopurno kotha
- "18+" ta shudhu ekta checkbox. Keu mittha bolle site janbe na. College e HSC er student thake, tai nijeder moddhe niyom kore dao ar report gulo niyomito dekho.
- Admin password kauke dio na. Kokhono `ADMIN_PASSWORD` chhara chalaio na (tahole admin page bondho thake).
- Ban kora hoy browser er ekta anonymous ID diye. Keu browser data muche ba arekta browser use korle ban bhangte pare. Eta shompurno upay na.
- College wifi te shobai ek IP theke ashe, tai IP diye ban kora hoyni.
- Report e shudhu shesh 40 ta message admin er kache jai, 14 din por muche jai.
- Kono student er kharap kichu hole college authority ke jonano uchit. Report gulo dekhar daitto tomar.
