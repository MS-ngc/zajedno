# Plan do prave aplikacije

Cilj: aplikacija koja lokalno radi stvarno, s jednim pravim korisnikom (Marko) i izmišljenim ostalim vozačima i putnicima. Pravila rada su u `CLAUDE.md`, pod "Kako se aplikacija sada koristi".

Redoslijed je prijedlog; Marko odlučuje. Svaki komad dobiva svoj `SPEC-slice-N.md` prije gradnje.

| Komad | Sadržaj | Stanje |
|---|---|---|
| 1 | Poklapanje u bazi, ekran pretrage i rezultata | Gotovo (7. 12. 2026.) |
| 2 | Prijava e-mailom i lozinkom, profil (ime; za vozača auto i registracija), pravila pristupa po korisniku | Gotovo (7. 12. 2026.) |
| 3 | Vožnja na datum (slobodna mjesta po danu, vozač može otkazati jedan dan), objava rute (Nova ruta) s pravom pretragom adresa i kartom, prave adrese i u pretrazi | Čeka specifikaciju |
| 4 | Zahtjevi i odobravanje u oba smjera (15 min, odbijanje, istek), testna ploča "Simuliraj vozača" | Čeka specifikaciju |
| 5 | Današnja vožnja: statusi (krenuo, blizu, na točki), kraj vožnje, putnici koji nisu došli, testna ploča "Simuliraj vožnju" | Čeka specifikaciju |

## Otvorena pitanja za Marka

- **Detalji vožnje** (klik na karticu u rezultatima): sada, bez gumba "Pošalji zahtjev", ili zajedno sa zahtjevima u komadu 4.
- **Hod od iskrcaja** na kartici rezultata: poredak koristi ukupni hod, a kartica pokazuje samo hod do ukrcaja.
- **Vožnja na datum prije zahtjeva:** model sada ima jedan broj slobodnih mjesta za sve dane. Zahtjevi (komad 4) trebaju mjesta po datumu, zato je komad 3 prije njih.

## Kasnije, izvan opsega dok Marko ne kaže drugačije

Ocjene vožnje, prijava problema, obavijesti, objava na internetu, više pravih korisnika, pravna pitanja (naknada, gotovina, privatnost), provjera vozača, odluka PWA ili nativna aplikacija (lokacija u pozadini, obavijesti na iPhoneu).

## Tehničke napomene

- Pretraga adresa: Photon (OpenStreetMap), jer javni Nominatim ne dopušta automatsko dovršavanje dok korisnik tipka. Karta: OpenStreetMap pločice. Za jednog korisnika lokalno oboje je besplatno i bez ključa.
- Pretraga adresa šalje upisani tekst vanjskom poslužitelju (Photon). Za lokalno testiranje to je u redu; prije pravih korisnika treba provjeriti uvjete i privatnost.
