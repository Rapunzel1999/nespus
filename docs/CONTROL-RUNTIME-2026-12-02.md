# CONTROL — runtime Nespus, 2 decembrie 2026

Verdict: **acceptat pentru scopul verificat**.

Revizie independentă efectuată de coordonatorul ATLAS pe commitul `51b8c0657146281ea548d23c9d78b265017aa1c7`, PR #59. Baza este `a5f34e98c6ce2b98fcf6a3491409cc58e63a7fd3`.

Au fost citite diferența integrală din `lib/document.html`, raportul `RUNTIME-2026-12-02.md`, rezultatele brute ale celor 24 de probe și ale celor două dimensiuni UI, scriptul `tools/qa/runtime-browser.mjs`, rutele API, modelul datelor și salvarea ciornei din `public/app.js`.

Corecția rezolvă contradicția dintre salvarea reală și afirmația veche că mesajul nu se salvează. Noul text corespunde sursei: salvare pe server, fotografie opțională, ciornă locală fără fotografie, distribuire manuală, beta de 1/3/7 zile fără plăți și acces blocat la expirare fără purjare automată. Modificarea produsului este limitată la patru răspunsuri și subsol; logica API, schema și scripturile aplicației nu sunt schimbate.

Probele brute disting corect funcționalitatea testată pe baza inițială de verificarea UI după corecția textelor. SHA-256 recalculat pentru documentul final: `f9b5d974a90f8781453927f036193e295e87f1e2c5147fac7c54117d02b67233`, identic cu dovada UI. Metadatele GitHub confirmă draft deschis, fără merge, cu baza main indicată; verificările CI consultate sunt reușite.

Nu s-a identificat o corecție necesară în aria acestui patch. Review-ul nu repetă probele deja acceptate și nu pretinde o nouă testare vizuală independentă a capturilor. Domeniul găzduit, iPhone/Safari fizic, camera QR, politica de purjare și lansarea comercială rămân în afara dovezii locale.