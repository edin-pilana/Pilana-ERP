import { supabase } from './supabaseClient';

const META_REGEX = /\s*\[\[META:(\{[\s\S]*?\})\]\]\s*$/;
const PRAVILA_MODUL_IME = 'notifikacije_pravila';
const PRAVILA_LS_KEY = 'erp_notifikacije_pravila_cache';
export const POLITIKA_MODUL_IME = 'notifikacije_politika';
const POLITIKA_LS_KEY = 'erp_notifikacije_politika_cache';

export const NOTIF_KATEGORIJE = [
    { id: 'PONUDE_RABAT', kratki: 'Rabat', naziv: 'Ručni rabat i cijene (Ponude)', ikona: '🏷️', grupa: 'Komercijala', defaultNivo: 'ŽUTO', opis: 'Upozorenja kada neko ručno promijeni rabat ili cijenu na ponudi' },
    { id: 'PONUDE_ODOBRENJE', kratki: 'Ponuda/RN', naziv: 'Odobrenje Ponuda ↔ RN', ikona: '📝', grupa: 'Komercijala', defaultNivo: 'CRVENO', opis: 'Zahtjevi za odobrenje kada Radni Nalog odstupa od zaključane Ponude' },
    { id: 'DOSPJELI_RACUNI', kratki: 'Dugovanja', naziv: 'Dospjeli neplaćeni računi', ikona: '🧾', grupa: 'Finansije', defaultNivo: 'ŽUTO', opis: 'Automatski podsjetnici za kupce koji kasne sa plaćanjem faktura' },
    { id: 'BLAGAJNA_ALARM', kratki: 'Blagajna', naziv: 'Alarmi Blagajne i Kase', ikona: '💵', grupa: 'Finansije', defaultNivo: 'CRVENO', opis: 'Kritične izmjene, storniranja i brisanja uplata/isplata u blagajni' },
    { id: 'REKLAMACIJE', kratki: 'Reklamacije', naziv: 'Reklamacije i Povrati', ikona: '⚠️', grupa: 'Komercijala', defaultNivo: 'CRVENO', opis: 'Nove reklamacije paketa od kupaca i zahtjevi za odobrenje povrata' },
    { id: 'OTPREMNICE_ALARM', kratki: 'Otpremnice', naziv: 'Alarmi Otpremnica i Utovara', ikona: '🚚', grupa: 'Logistika', defaultNivo: 'ŽUTO', opis: 'Povrati djelimične otpreme, storniranja i izmjene otpremnica' },
    { id: 'PROIZVODNJA_LAGER', kratki: 'Pogon/Lager', naziv: 'Pogon, Prijem i Zastoji', ikona: '🏭', grupa: 'Proizvodnja', defaultNivo: 'ŽUTO', opis: 'Zastoji mašina, otključavanje/brisanje paketa i alarmi u pogonu' },
    { id: 'NISKE_ZALIHE', kratki: 'Min. Zaliha', naziv: 'Niske zalihe na lageru', ikona: '📦', grupa: 'Proizvodnja', defaultNivo: 'ŽUTO', opis: 'Upozorenje kada količina artikla na lageru padne ispod minimalnog praga (m³)' },
    { id: 'HR_ODMOR', kratki: 'HR Odmor', naziv: 'HR Odmori i Radno vrijeme', ikona: '🏖️', grupa: 'Ljudski resursi', defaultNivo: 'ŽUTO', opis: 'Zahtjevi radnika za godišnji odmor, bolovanje i korekcije sati' },
    { id: 'LICNE_PORUKE', kratki: 'Lične', naziv: 'Lične poruke za korisnika', ikona: '🎯', grupa: 'Lično', defaultNivo: 'INFO', opis: 'Poruke naslovljene direktno na konkretnog radnika (npr. odobren godišnji)' },
];

export const DEFAULT_NOTIF_POLITIKA = {
    globalnoOmoguceno: true,
    // 1. KADA (Raspored, Tiho vrijeme, Vikend, Anti-spam, Dnevni podsjetnici)
    kada: {
        tihoVrijemeOmoguceno: false,
        tihoOd: '22:00',
        tihoDo: '06:30',
        hitnoPremoscavaTihoVrijeme: true, // CRVENO i zahtjevi za odobrenje prolaze i noću
        vikendSamoHitno: false, // Nedjeljom utišaj ŽUTO/INFO push poruke
        dedupProzorMinuta: 1, // Sprječava dupliranje identičnog alarma u X minuta
        vrijemeDnevnogPodsjetnika: '07:30',
    },
    // 2. KOJE (Pragovi okidanja i pravila po svakoj vrsti događaja)
    pragovi: {
        minRabatUpozorenjePosto: 0,
        minZastojMasineMinuta: 15,
        minDanaKasnjenjaRacuna: 1,
        minIznosDugaRacunaKM: 10,
    },
    dogadjaji: Object.fromEntries(
        [
            ['PONUDE_RABAT', { aktivno: true, nivo: 'ŽUTO', zvonce: true, toast: true, zvuk: true, push: true, eksterni: false }],
            ['PONUDE_ODOBRENJE', { aktivno: true, nivo: 'CRVENO', zvonce: true, toast: true, zvuk: true, push: true, eksterni: true }],
            ['DOSPJELI_RACUNI', { aktivno: true, nivo: 'ŽUTO', zvonce: true, toast: true, zvuk: false, push: true, eksterni: false }],
            ['BLAGAJNA_ALARM', { aktivno: true, nivo: 'CRVENO', zvonce: true, toast: true, zvuk: true, push: true, eksterni: true }],
            ['REKLAMACIJE', { aktivno: true, nivo: 'CRVENO', zvonce: true, toast: true, zvuk: true, push: true, eksterni: true }],
            ['OTPREMNICE_ALARM', { aktivno: true, nivo: 'ŽUTO', zvonce: true, toast: true, zvuk: true, push: true, eksterni: false }],
            ['PROIZVODNJA_LAGER', { aktivno: true, nivo: 'ŽUTO', zvonce: true, toast: true, zvuk: true, push: false, eksterni: false }],
            ['NISKE_ZALIHE', { aktivno: true, nivo: 'ŽUTO', zvonce: true, toast: true, zvuk: false, push: true, eksterni: false }],
            ['HR_ODMOR', { aktivno: true, nivo: 'ŽUTO', zvonce: true, toast: true, zvuk: true, push: true, eksterni: false }],
            ['LICNE_PORUKE', { aktivno: true, nivo: 'INFO', zvonce: true, toast: true, zvuk: true, push: true, eksterni: false }],
        ]
    ),
    // 3. KOME (Fino upravljanje kanalima po korisniku: ko prima Push na mobitel, ko na laptop, a ko samo u aplikaciji)
    kanaliKorisnika: {}, // { [username]: { zvonce: true, toast: true, zvuk: true, pushDesktop: true, pushMobile: true } }
    // 4. KAKO (Izgled na ekranu, pozicija, trajanje, zvuk, stil Push poruke na zaključanom ekranu)
    kako: {
        toastPozicija: 'top-right', // 'top-right' | 'top-center' | 'bottom-right'
        toastTrajanjeSekundi: 6,
        toastHitnoTrajanjeSekundi: 10,
        zvukStil: 'chime', // 'chime' | 'industrial' | 'soft' | 'off'
        vibracijaMobitel: true,
        prikaziSazetakPriPrijavi: true,
        zadrziHitniPushNaEkranu: true, // requireInteraction za CRVENO / odobrenja
        prikaziImeRadnikaUPushu: true,
        sakrijIznoseNaZakljucanomEkranu: false,
    },
};

export const MODUL_META = {
    prijem: { naziv: 'Prijem Trupaca', appId: 'prijem', dozvola: 'Prijem trupaca', ikona: '🌲' },
    prorez: { naziv: 'Prorez', appId: 'prorez', dozvola: 'Prorez (Trupci)', ikona: '🪚' },
    pilana: { naziv: 'Pilana', appId: 'pilana', dozvola: 'Pilana (Izlaz)', ikona: '🪵' },
    dorada: { naziv: 'Dorada', appId: 'dorada', dozvola: 'Dorada (Ulaz/Izlaz)', ikona: '🔄' },
    planiranje: { naziv: 'Planiranje', appId: 'planiranje', dozvola: 'Planiranje Proizvodnje', ikona: '📅' },
    lager: { naziv: 'Lager Paketa', appId: 'lager', dozvola: 'Lager Paketa', ikona: '📦' },
    ponude: { naziv: 'Ponude', appId: 'ponude', dozvola: 'Ponude', ikona: '📝' },
    radni_nalog: { naziv: 'Radni Nalozi', appId: 'radni_nalozi', dozvola: 'Radni Nalozi', ikona: '⚙️' },
    otpremnice: { naziv: 'Otpremnice', appId: 'otpremnice', dozvola: 'Otpremnice i Izdatnice', ikona: '🚚' },
    racuni: { naziv: 'Računi', appId: 'racuni', dozvola: 'Računi', ikona: '🧾' },
    blagajna: { naziv: 'Blagajna', appId: 'blagajna', dozvola: 'Blagajna (Keš)', ikona: '💵' },
    reklamacije: { naziv: 'Reklamacije', appId: 'reklamacije', dozvola: 'Reklamacije i Povrati', ikona: '⚠️' },
    hr_modul: { naziv: 'HR & Odsustva', appId: 'hr', dozvola: 'HR Dashboard', ikona: '👥' },
    kiosk: { naziv: 'Prijava na Rad', appId: 'kiosk', dozvola: 'Prijava na Rad', ikona: '🕒' },
    podesavanja: { naziv: 'Postavke', appId: 'podesavanja', dozvola: 'Podešavanja', ikona: '⚙️' },
    analitika: { naziv: 'Analitika', appId: 'analitika', dozvola: 'Analitika', ikona: '📊' },
    forenzika: { naziv: 'Kontrolni Toranj', appId: 'toranj', dozvola: 'Kontrolni Toranj', ikona: '🕵️' },
    nadzor: { naziv: 'Nadzorni Centar', appId: 'nadzor', dozvola: 'Superadmin', ikona: '🛡️' },
};

const normText = (v) => String(v || '').trim().toLowerCase();

let pravilaCache = null;
let pravilaLoadedAt = 0;

export const getCachedPravilaNotifikacija = () => {
    if (pravilaCache && typeof pravilaCache === 'object') return pravilaCache;
    if (typeof window !== 'undefined') {
        try {
            const raw = localStorage.getItem(PRAVILA_LS_KEY);
            if (raw) {
                pravilaCache = JSON.parse(raw);
                return pravilaCache;
            }
        } catch (e) {}
    }
    return {};
};

export const ucitajPravilaNotifikacija = async (force = false) => {
    const now = Date.now();
    if (!force && pravilaCache && now - pravilaLoadedAt < 8000) {
        return pravilaCache;
    }
    try {
        const { data } = await supabase
            .from('ui_postavke')
            .select('postavke_jsonb')
            .eq('modul_ime', PRAVILA_MODUL_IME)
            .maybeSingle();
        const mapa = (data?.postavke_jsonb && typeof data.postavke_jsonb === 'object') ? data.postavke_jsonb : {};
        pravilaCache = mapa;
        pravilaLoadedAt = now;
        if (typeof window !== 'undefined') {
            try { localStorage.setItem(PRAVILA_LS_KEY, JSON.stringify(mapa)); } catch (e) {}
        }
        return mapa;
    } catch (e) {
        return getCachedPravilaNotifikacija();
    }
};

export const spasiPravilaNotifikacija = async (mapa) => {
    const clean = (mapa && typeof mapa === 'object') ? mapa : {};
    const { error } = await supabase
        .from('ui_postavke')
        .upsert([{ modul_ime: PRAVILA_MODUL_IME, postavke_jsonb: clean }], { onConflict: 'modul_ime' });
    if (!error) {
        pravilaCache = clean;
        pravilaLoadedAt = Date.now();
        if (typeof window !== 'undefined') {
            try { localStorage.setItem(PRAVILA_LS_KEY, JSON.stringify(clean)); } catch (e) {}
            window.dispatchEvent(new CustomEvent('notifikacije_updated'));
        }
    }
    return { error };
};

export const getPraviloKorisnika = (user, pravilaMapa = null) => {
    if (!user) return null;
    const mapa = pravilaMapa || getCachedPravilaNotifikacija();
    if (!mapa || typeof mapa !== 'object') return null;
    const uKey = normText(user.username);
    const iKey = normText(user.ime_prezime);
    if (uKey && mapa[uKey]) return mapa[uKey];
    if (iKey && mapa[iKey]) return mapa[iKey];
    const matchKey = Object.keys(mapa).find((k) => {
        const nk = normText(k);
        return (uKey && nk === uKey) || (iKey && nk === iKey);
    });
    return matchKey ? mapa[matchKey] : null;
};

let politikaCache = null;
let politikaLoadedAt = 0;

export const spojiPolitikuSaDefaultima = (raw = {}) => {
    const p = (raw && typeof raw === 'object') ? raw : {};
    const dogadjaji = { ...DEFAULT_NOTIF_POLITIKA.dogadjaji };
    if (p.dogadjaji && typeof p.dogadjaji === 'object') {
        Object.keys(dogadjaji).forEach((k) => {
            if (p.dogadjaji[k] && typeof p.dogadjaji[k] === 'object') {
                dogadjaji[k] = { ...dogadjaji[k], ...p.dogadjaji[k] };
            }
        });
    }
    return {
        globalnoOmoguceno: p.globalnoOmoguceno !== false,
        kada: { ...DEFAULT_NOTIF_POLITIKA.kada, ...(p.kada || {}) },
        pragovi: { ...DEFAULT_NOTIF_POLITIKA.pragovi, ...(p.pragovi || {}) },
        dogadjaji,
        kanaliKorisnika: (p.kanaliKorisnika && typeof p.kanaliKorisnika === 'object') ? p.kanaliKorisnika : {},
        kako: { ...DEFAULT_NOTIF_POLITIKA.kako, ...(p.kako || {}) },
    };
};

export const getCachedPolitikaNotifikacija = () => {
    if (politikaCache) return politikaCache;
    if (typeof window !== 'undefined') {
        try {
            const raw = localStorage.getItem(POLITIKA_LS_KEY);
            if (raw) {
                politikaCache = spojiPolitikuSaDefaultima(JSON.parse(raw));
                return politikaCache;
            }
        } catch (e) {}
    }
    return spojiPolitikuSaDefaultima({});
};

export const ucitajPolitikuNotifikacija = async (force = false) => {
    const now = Date.now();
    if (!force && politikaCache && now - politikaLoadedAt < 8000) {
        return politikaCache;
    }
    try {
        const { data } = await supabase
            .from('ui_postavke')
            .select('postavke_jsonb')
            .eq('modul_ime', POLITIKA_MODUL_IME)
            .maybeSingle();
        const merged = spojiPolitikuSaDefaultima(data?.postavke_jsonb || {});
        politikaCache = merged;
        politikaLoadedAt = now;
        if (typeof window !== 'undefined') {
            try { localStorage.setItem(POLITIKA_LS_KEY, JSON.stringify(merged)); } catch (e) {}
        }
        return merged;
    } catch (e) {
        return getCachedPolitikaNotifikacija();
    }
};

export const spasiPolitikuNotifikacija = async (novaPolitika) => {
    const clean = spojiPolitikuSaDefaultima(novaPolitika);
    const { error } = await supabase
        .from('ui_postavke')
        .upsert([{ modul_ime: POLITIKA_MODUL_IME, postavke_jsonb: clean }], { onConflict: 'modul_ime' });
    if (!error) {
        politikaCache = clean;
        politikaLoadedAt = Date.now();
        if (typeof window !== 'undefined') {
            try {
                localStorage.setItem(POLITIKA_LS_KEY, JSON.stringify(clean));
                localStorage.setItem('erp_notif_sound_style', clean.kako?.zvukStil || 'chime');
            } catch (e) {}
            window.dispatchEvent(new CustomEvent('notifikacije_politika_updated', { detail: clean }));
            window.dispatchEvent(new CustomEvent('notifikacije_updated'));
        }
    }
    return { error, politika: clean };
};

export const getKanaliKorisnika = (user, politikaOverride = null) => {
    const pol = politikaOverride || getCachedPolitikaNotifikacija();
    const mapa = pol?.kanaliKorisnika || {};
    const uKey = normText(user?.username);
    const iKey = normText(user?.ime_prezime);
    const custom = (uKey && mapa[uKey]) || (iKey && mapa[iKey]) || null;
    return {
        zvonce: custom?.zvonce !== false,
        toast: custom?.toast !== false,
        zvuk: custom?.zvuk !== false,
        pushDesktop: custom?.pushDesktop !== false,
        pushMobile: custom?.pushMobile !== false,
    };
};

export const daLiJeTrenutnoTihoVrijeme = (politikaOverride = null, nowDate = null) => {
    const pol = politikaOverride || getCachedPolitikaNotifikacija();
    const d = nowDate || new Date();
    const kada = pol?.kada || DEFAULT_NOTIF_POLITIKA.kada;

    if (kada.vikendSamoHitno && d.getDay() === 0) {
        return { tiho: true, razlog: 'vikend' };
    }
    if (!kada.tihoVrijemeOmoguceno) {
        return { tiho: false, razlog: null };
    }
    const toMin = (hhmm) => {
        const [h, m] = String(hhmm || '00:00').split(':').map((x) => parseInt(x, 10) || 0);
        return h * 60 + m;
    };
    const curMin = d.getHours() * 60 + d.getMinutes();
    const odMin = toMin(kada.tihoOd || '22:00');
    const doMin = toMin(kada.tihoDo || '06:30');
    const uOpsegu = odMin <= doMin
        ? (curMin >= odMin && curMin < doMin)
        : (curMin >= odMin || curMin < doMin);
    return { tiho: uOpsegu, razlog: uOpsegu ? 'nocni_mir' : null };
};

export const trebaLiIsporuciNaKanal = (log, user, kanal, politikaOverride = null) => {
    const pol = politikaOverride || getCachedPolitikaNotifikacija();
    if (pol.globalnoOmoguceno === false) return false;

    const kat = odrediKategorijuNotifikacije(log);
    const praviloDogadjaja = pol.dogadjaji?.[kat] || { aktivno: true, zvonce: true, toast: true, zvuk: true, push: true };
    if (praviloDogadjaja.aktivno === false) return false;

    const userKanali = getKanaliKorisnika(user, pol);
    const jeHitno =
        log?.nivo_alarma === 'CRVENO' ||
        praviloDogadjaja.nivo === 'CRVENO' ||
        String(log?.akcija || '').includes('ODOBRENJE');

    if (kanal === 'zvonce') {
        return praviloDogadjaja.zvonce !== false && userKanali.zvonce !== false;
    }

    // Provjera tihog vremena za ometajuće kanale (toast, zvuk, push)
    const tihoSt = daLiJeTrenutnoTihoVrijeme(pol);
    if (tihoSt.tiho && !(jeHitno && pol.kada?.hitnoPremoscavaTihoVrijeme !== false)) {
        if (kanal === 'zvuk' || kanal === 'pushDesktop' || kanal === 'pushMobile' || kanal === 'push') {
            return false;
        }
    }

    if (kanal === 'toast') return praviloDogadjaja.toast !== false && userKanali.toast !== false;
    if (kanal === 'zvuk') return praviloDogadjaja.zvuk !== false && userKanali.zvuk !== false && pol.kako?.zvukStil !== 'off';
    if (kanal === 'pushDesktop') return praviloDogadjaja.push !== false && userKanali.pushDesktop !== false;
    if (kanal === 'pushMobile') return praviloDogadjaja.push !== false && userKanali.pushMobile !== false;
    if (kanal === 'push') return praviloDogadjaja.push !== false && (userKanali.pushDesktop !== false || userKanali.pushMobile !== false);
    return true;
};

export const getPodrazumijevanaPravilaZaKorisnika = (user) => {
    const isAdminOrSuper = user?.uloga === 'superadmin' || user?.uloga === 'admin';
    const dozvole = Array.isArray(user?.dozvole) ? user.dozvole : [];
    const imaProizvodnju = dozvole.some((d) => ['Prijem trupaca', 'Prorez (Trupci)', 'Pilana (Izlaz)', 'Dorada (Ulaz/Izlaz)', 'Lager Paketa', 'Planiranje Proizvodnje'].includes(d));
    return {
        PONUDE_RABAT: isAdminOrSuper || dozvole.includes('Ponude'),
        PONUDE_ODOBRENJE: isAdminOrSuper || dozvole.includes('Ponude'),
        DOSPJELI_RACUNI: isAdminOrSuper || dozvole.includes('Računi') || dozvole.includes('Blagajna (Keš)'),
        BLAGAJNA_ALARM: isAdminOrSuper || dozvole.includes('Blagajna (Keš)'),
        REKLAMACIJE: isAdminOrSuper || dozvole.includes('Reklamacije i Povrati'),
        OTPREMNICE_ALARM: isAdminOrSuper || dozvole.includes('Otpremnice i Izdatnice'),
        PROIZVODNJA_LAGER: isAdminOrSuper || imaProizvodnju,
        NISKE_ZALIHE: isAdminOrSuper || dozvole.includes('Lager Paketa') || dozvole.includes('Planiranje Proizvodnje'),
        HR_ODMOR: isAdminOrSuper || dozvole.includes('HR Dashboard'),
        LICNE_PORUKE: true,
    };
};

export const getEfektivnaPravilaZaKorisnika = (user, pravilaMapa = null) => {
    const defaults = getPodrazumijevanaPravilaZaKorisnika(user);
    const custom = getPraviloKorisnika(user, pravilaMapa);
    if (!custom || typeof custom !== 'object') return defaults;
    const merged = { ...defaults };
    NOTIF_KATEGORIJE.forEach((cat) => {
        if (typeof custom[cat.id] === 'boolean') {
            merged[cat.id] = custom[cat.id];
        }
    });
    return merged;
};

export const normalizujModulKljuc = (modulIme) => {
    const raw = normText(modulIme);
    if (!raw || raw === 'home' || raw === 'dashboard') return 'home';
    if (raw === 'radni_nalozi' || raw === 'radni_nalog' || raw === 'nalozi') return 'radni_nalog';
    if (raw === 'hr' || raw === 'hr_modul' || raw === 'hr dashboard') return 'hr_modul';
    if (raw === 'toranj' || raw === 'forenzika' || raw === 'kontrolni toranj') return 'forenzika';
    if (raw === 'nadzor' || raw === 'nadzorni centar') return 'nadzor';
    if (raw === 'postavke' || raw === 'podesavanja' || raw === 'podešavanja') return 'podesavanja';
    if (raw === 'lager_paketa' || raw === 'lager') return 'lager';
    if (MODUL_META[raw]) return raw;
    return raw;
};

export const getNazivModula = (modulIme) => {
    const k = normalizujModulKljuc(modulIme);
    return MODUL_META[k]?.naziv || (modulIme ? String(modulIme) : 'Sistem');
};

export const formatirajMetapodatkeNotifikacije = (detaljiTekst, meta = null) => {
    const cistTekst = String(detaljiTekst || '').replace(META_REGEX, '').trim();
    if (!meta || typeof meta !== 'object') return cistTekst;
    const cleanedMeta = {};
    Object.keys(meta).forEach((k) => {
        if (meta[k] !== undefined && meta[k] !== null && meta[k] !== '') {
            cleanedMeta[k] = meta[k];
        }
    });
    if (Object.keys(cleanedMeta).length === 0) return cistTekst;
    return `${cistTekst} [[META:${JSON.stringify(cleanedMeta)}]]`;
};

export const parsirajMetapodatkeNotifikacije = (logOrDetalji) => {
    const raw = typeof logOrDetalji === 'string' ? logOrDetalji : String(logOrDetalji?.detalji || '');
    const match = raw.match(META_REGEX);
    if (!match) {
        return { cleanDetalji: raw, meta: {} };
    }
    let meta = {};
    try {
        meta = JSON.parse(match[1]) || {};
    } catch (e) {
        meta = {};
    }
    const cleanDetalji = raw.replace(META_REGEX, '').trim();
    return { cleanDetalji, meta };
};

export const ocistiTekstDetalja = (detalji) => parsirajMetapodatkeNotifikacije(detalji).cleanDetalji;

/**
 * Deduplicira identične događaje (isti korisnik, akcija, tekst i ista minuta) da spriječi šum u listi i historiji.
 */
export const deduplicirajNotifikacije = (lista = []) => {
    const mapa = new Map();
    const out = [];
    (lista || []).forEach((item) => {
        if (!item) return;
        const clean = ocistiTekstDetalja(item.detalji || '').trim();
        const minuta = String(item.vrijeme || item.created_at || '').slice(0, 16);
        const kljuc = `${String(item.akcija || '').toUpperCase()}|${String(item.korisnik || '').toLowerCase()}|${clean}|${minuta}`;
        if (mapa.has(kljuc)) {
            const postojeci = mapa.get(kljuc);
            postojeci._ponavljanja = (postojeci._ponavljanja || 1) + 1;
            postojeci._duplikatIds = [...(postojeci._duplikatIds || [postojeci.id]), item.id];
        } else {
            const kopija = { ...item, _ponavljanja: 1, _duplikatIds: [item.id] };
            mapa.set(kljuc, kopija);
            out.push(kopija);
        }
    });
    return out;
};

/**
 * Izvlači strukturiranu promjenu stanja (KO MIJENJA + PRETHODNO STANJE -> NOVO STANJE) iz teksta i metapodataka obavještenja.
 */
export const izvuciPromjenuStanja = (log) => {
    if (!log) return { ko: 'Sistem', prethodno: null, novo: null, opisPromjene: '' };
    const { cleanDetalji, meta } = parsirajMetapodatkeNotifikacije(log);
    const ko = log.korisnik || 'Sistem';
    const akc = String(log.akcija || '').toUpperCase();
    const txt = cleanDetalji || '';

    // 1. Eksplicitni metapodaci ako postoje
    if (meta.staro_stanje || meta.novo_stanje) {
        return { ko, prethodno: meta.staro_stanje || '—', novo: meta.novo_stanje || '—', opisPromjene: 'Direktna izmjena' };
    }

    // 2. Ručna korekcija rabata: "...povećan na 15.00% (Sistem davao: 7.5%)"
    const rabatMatch = txt.match(/na\s+([0-9.,]+%)\s*\(Sistem davao:\s*([0-9.,]+%)\)/i);
    if (rabatMatch) {
        return {
            ko,
            prethodno: `Sistemski rabat: ${rabatMatch[2]}`,
            novo: `Ručni rabat: ${rabatMatch[1]}`,
            opisPromjene: 'Korekcija rabata',
        };
    }

    // 3. Promjena statusa: "prebačen iz X u Y" ili "vraćen iz statusa X u Y"
    const statusMatch = txt.match(/(?:prebačen|vraćen|vraćena)\s+iz(?:\s+statusa)?\s+([A-ZČĆŽŠĐ0-9_ -]+?)\s+u\s+([A-ZČĆŽŠĐ0-9_ -]+?)(?:[!.(),]|$)/i);
    if (statusMatch) {
        return {
            ko,
            prethodno: `Status: ${statusMatch[1].trim()}`,
            novo: `Status: ${statusMatch[2].trim()}`,
            opisPromjene: 'Promjena statusa dokumenta',
        };
    }

    // 4. Strelice "A -> B" ili "A → B"
    const arrowMatch = txt.match(/([^:;()]{2,55}?)\s*(?:->|→)\s*([^:;()]{2,55})/);
    if (arrowMatch && !/\d{4}-\d{2}-\d{2}/.test(arrowMatch[1])) {
        return {
            ko,
            prethodno: arrowMatch[1].trim(),
            novo: arrowMatch[2].trim(),
            opisPromjene: 'Izmjena vrijednosti',
        };
    }

    // 5. Specifične akcije (Brisanje, Reklamacija, Kreditni limit, Korekcija paketa, Odmor)
    if (akc.includes('BRISANJ') || akc.includes('OBRISAN')) {
        return { ko, prethodno: 'Aktivan zapis u bazi', novo: 'OBRISANO / UKLONJENO', opisPromjene: 'Brisanje zapisa' };
    }
    if (akc.includes('KREDITNI_LIMIT')) {
        return { ko, prethodno: 'Prethodni kreditni limit kupca', novo: txt, opisPromjene: 'Izmjena kreditnog limita' };
    }
    if (akc.includes('REKLAMACIJ')) {
        const jeNova = akc.includes('NOVA');
        return {
            ko,
            prethodno: jeNova ? 'Isporučena roba kod kupca' : 'Reklamacija na čekanju',
            novo: akc.includes('ODOBREN') ? 'ODOBRENA REKLAMACIJA' : akc.includes('ODBIJEN') ? 'ODBIJENA REKLAMACIJA' : 'ČEKA ODOBRENJE UPRAVE',
            opisPromjene: 'Status reklamacije',
        };
    }
    if (akc.includes('ODMOR') || akc.includes('ODSUSTV')) {
        return {
            ko,
            prethodno: akc.includes('ZAHTJEV') && !akc.includes('ODOBREN') && !akc.includes('ODBIJEN') ? 'Novi zahtjev radnika' : 'Zahtjev NA ČEKANJU',
            novo: akc.includes('ODOBREN') ? 'ODOBRENO ODSUSTVO' : akc.includes('ODBIJEN') ? 'ODBIJENO ODSUSTVO' : 'NA ČEKANJU ODOBRENJA',
            opisPromjene: 'HR zahtjev',
        };
    }
    if (akc.includes('IZMJENA_U_PAKETU')) {
        return { ko, prethodno: 'Prethodno stanje stavke u paketu', novo: txt, opisPromjene: 'Korekcija količine u paketu' };
    }
    if (akc.includes('TRAŽI_ODOBRENJE_PONUDE')) {
        return { ko, prethodno: 'Zaključana ponuda / RN', novo: 'Zatražena izmjena (Čeka odobrenje)', opisPromjene: 'Izmjena u proizvodnji' };
    }

    return { ko, prethodno: 'Prethodno stanje', novo: log.akcija || 'Nova aktivnost', opisPromjene: 'Sistemski događaj' };
};

export const odrediModuleNotifikacije = (log) => {
    if (!log) return [];
    const { cleanDetalji, meta } = parsirajMetapodatkeNotifikacije(log);

    if (meta.moduli && Array.isArray(meta.moduli) && meta.moduli.length > 0) {
        return Array.from(new Set(meta.moduli.map(normalizujModulKljuc)));
    }
    if (meta.modul) {
        return [normalizujModulKljuc(meta.modul)];
    }

    const akc = String(log.akcija || '').toUpperCase();
    const det = String(cleanDetalji || '').toUpperCase();
    const moduli = new Set();

    if (akc.includes('TRAŽI_ODOBRENJE_PONUDE') || akc.includes('ODOBRENA_IZMJENA_PONUDE') || akc.includes('ALARM_PONUDE')) {
        moduli.add('ponude');
        if (det.includes('RN-') || det.includes('RADNI NALOG')) moduli.add('radni_nalog');
        return Array.from(moduli);
    }

    if (akc.includes('REKLAMACIJ')) moduli.add('reklamacije');
    if (akc.includes('ODMOR') || akc.includes('ODSUSTV') || akc.includes('BOLOVANJ') || akc.includes('RADNOG_VREMENA') || akc.includes('SMJEN') || akc.startsWith('HR_')) {
        moduli.add('hr_modul');
    }
    if (akc.includes('KASA') || akc.includes('BLAGAJN') || akc.includes('UPLAT') || akc.includes('ISPLAT')) {
        moduli.add('blagajna');
    }
    if (akc.includes('OTPREMNIC') || akc.includes('OTPREM') || akc.includes('UTOVAR') || akc.includes('IZDATNIC')) {
        moduli.add('otpremnice');
    }
    if (akc.includes('RAČUN') || akc.includes('RACUN') || akc.includes('FAKTUR')) {
        moduli.add('racuni');
    }
    if (akc.includes('PONUD') || akc.includes('RABAT')) {
        moduli.add('ponude');
    }
    if (akc.includes('_RN') || akc.endsWith('RN') || akc.includes('RADNI_NALOG') || akc.includes('NALOG')) {
        moduli.add('radni_nalog');
    }
    if (akc.includes('DORADA')) moduli.add('dorada');
    if (akc.includes('PROREZ')) moduli.add('prorez');
    if (akc.includes('PRIJEM') || akc.includes('TRUPAC') || akc.includes('TRUPCA') || akc.includes('SUMARIJ')) moduli.add('prijem');
    if (akc.includes('PLANIRANJ') || akc.includes('RASPORED') || akc.includes('TEHNOLOGIJ') || akc.includes('DNEVNIK_MASINE')) moduli.add('planiranje');
    if (akc.includes('LAGER') || akc.includes('NISKE_ZALIHE') || akc.includes('PAKET_RASTUREN') || akc.includes('OTKLJUČAN_PAKET') || akc.includes('OTKLJUCAN_PAKET') || akc.includes('OBRISAN_PAKET')) moduli.add('lager');
    if (!akc.includes('DORADA') && (akc.includes('PILANA') || akc.includes('ZAKLJUČEN_PAKET') || akc.includes('ZAKLJUCEN_PAKET') || akc.includes('DODANA_STAVKA_U_PAKET') || akc.includes('IZMJENA_U_PAKETU'))) {
        moduli.add('pilana');
    }
    if (akc.includes('KUPCA') || akc.includes('KATALOG') || akc.includes('MASIN') || akc.includes('PREVOZNIK') || akc.includes('PODRUZNIC') || akc.includes('PROIZVOD') || akc.includes('MASOVNA_IZMJENA') || akc.includes('RADNIK') || akc.includes('BRENDING') || akc.includes('POSTAVK')) {
        moduli.add('podesavanja');
    }
    if (akc.includes('ANALITIK') || akc.includes('IZVJESTAJ')) moduli.add('analitika');

    if (moduli.size === 0) {
        if (/\bPON-[A-Z0-9-]+/.test(det)) moduli.add('ponude');
        if (/\bRN-[A-Z0-9-]+/.test(det)) moduli.add('radni_nalog');
        if (/\bOTP-[A-Z0-9-]+/.test(det)) moduli.add('otpremnice');
        if (/\bRAC-[A-Z0-9-]+/.test(det)) moduli.add('racuni');
        if (/\bKASA-[A-Z0-9-]+/.test(det)) moduli.add('blagajna');
        if (/\bTR-[A-Z0-9-]+/.test(det)) moduli.add('prijem');
        if (/\bPK-[A-Z0-9-]+/.test(det)) moduli.add('lager');
    }

    return Array.from(moduli);
};

export const odrediKategorijuNotifikacije = (log) => {
    if (!log) return 'PROIZVODNJA_LAGER';
    const { meta } = parsirajMetapodatkeNotifikacije(log);
    if (meta.target_user || meta.target_username) return 'LICNE_PORUKE';
    if (meta.kategorija) return meta.kategorija;

    const akc = String(log.akcija || '').toUpperCase();
    if (akc.includes('DOSPJELI_RACUN')) return 'DOSPJELI_RACUNI';
    if (akc.includes('NISKE_ZALIHE')) return 'NISKE_ZALIHE';
    if (akc.includes('RABAT')) return 'PONUDE_RABAT';
    if (akc.includes('TRAŽI_ODOBRENJE_PONUDE') || akc.includes('ALARM_PONUDE') || akc.includes('ODOBRENA_IZMJENA_PONUDE') || meta.approval_type === 'ODOBRENJE_PONUDE') {
        return 'PONUDE_ODOBRENJE';
    }
    if (akc.includes('REKLAMACIJ') || meta.approval_type === 'REKLAMACIJA') return 'REKLAMACIJE';
    if (akc.includes('ODMOR') || akc.includes('ODSUSTV') || akc.includes('RADNOG_VREMENA') || meta.approval_type === 'ZAHTJEV_ODMOR') {
        return 'HR_ODMOR';
    }
    if (akc.includes('KASA') || akc.includes('BLAGAJN') || akc.includes('UPLAT')) return 'BLAGAJNA_ALARM';
    if (akc.includes('OTPREM') || akc.includes('UTOVAR') || akc.includes('IZDATNIC')) return 'OTPREMNICE_ALARM';

    const moduli = odrediModuleNotifikacije(log);
    if (moduli.includes('reklamacije')) return 'REKLAMACIJE';
    if (moduli.includes('hr_modul')) return 'HR_ODMOR';
    if (moduli.includes('blagajna')) return 'BLAGAJNA_ALARM';
    if (moduli.includes('otpremnice')) return 'OTPREMNICE_ALARM';
    if (moduli.includes('ponude')) return 'PONUDE_RABAT';
    return 'PROIZVODNJA_LAGER';
};

export const daLiPripadaModulu = (log, modulIme) => {
    const kljuc = normalizujModulKljuc(modulIme);
    if (!kljuc || kljuc === 'home' || kljuc === 'nadzor' || kljuc === 'forenzika') {
        return true;
    }
    const moduli = odrediModuleNotifikacije(log);
    return moduli.includes(kljuc);
};

export const daLiKorisnikImaDozvoluZaModul = (user, modulKey) => {
    if (!user) return false;
    const kljuc = normalizujModulKljuc(modulKey);
    if (kljuc === 'nadzor') return user.uloga === 'superadmin';
    if (user.uloga === 'superadmin' || user.uloga === 'admin') return true;
    if (kljuc === 'home') return true;
    const dozvole = Array.isArray(user.dozvole) ? user.dozvole : [];
    if (kljuc === 'planiranje') {
        return dozvole.includes('Planiranje Proizvodnje') || dozvole.includes('Planiranje (Samo Pregled)');
    }
    const meta = MODUL_META[kljuc];
    if (!meta?.dozvola) return false;
    return dozvole.includes(meta.dozvola);
};

export const daLiJeLicnaNotifikacija = (log) => {
    const { meta } = parsirajMetapodatkeNotifikacije(log);
    return Boolean(meta.target_user || meta.target_username);
};

export const daLiJeLicnaNotifikacijaZaKorisnika = (log, user) => {
    if (!log || !user) return false;
    const { meta } = parsirajMetapodatkeNotifikacije(log);
    if (!meta.target_user && !meta.target_username) return false;

    const uIme = normText(user.ime_prezime);
    const uUser = normText(user.username);
    const tIme = normText(meta.target_user);
    const tUser = normText(meta.target_username);

    if (tIme && (uIme === tIme || (uUser && uUser === tIme))) return true;
    if (tUser && (uUser === tUser || (uIme && uIme === tUser))) return true;
    return false;
};

export const daLiJeNotifikacijaZaKorisnika = (log, user, pravilaMapaOverride = null, politikaOverride = null) => {
    if (!log || !user || (!user.ime_prezime && !user.username)) return false;
    const pol = politikaOverride || getCachedPolitikaNotifikacija();
    if (pol?.globalnoOmoguceno === false) return false;

    const { meta } = parsirajMetapodatkeNotifikacije(log);
    const praviloKorisnika = getPraviloKorisnika(user, pravilaMapaOverride);
    const kategorija = odrediKategorijuNotifikacije(log);
    if (pol?.dogadjaji?.[kategorija]?.aktivno === false) return false;

    // 1. Lično adresirane notifikacije -> vidi ISKLJUČIVO taj korisnik (osim ako mu admin eksplicitno nije isključio LICNE_PORUKE)
    if (meta.target_user || meta.target_username) {
        if (!daLiJeLicnaNotifikacijaZaKorisnika(log, user)) return false;
        if (praviloKorisnika && praviloKorisnika.LICNE_PORUKE === false) return false;
        return true;
    }

    // 2. Samo aktivni alarmi (CRVENO/ŽUTO) ili eksplicitni zahtjevi za odobrenje idu u zvonce/push
    const jeAlarmIliZahtjev =
        log.nivo_alarma === 'CRVENO' ||
        log.nivo_alarma === 'ŽUTO' ||
        Boolean(meta.approval_type) ||
        Boolean(meta.target_permission) ||
        Boolean(meta.target_role);

    if (!jeAlarmIliZahtjev) return false;

    // 3. Eksplicitno ograničenje uloge (npr. samo superadmin)
    if (meta.target_role) {
        const roles = Array.isArray(meta.target_role) ? meta.target_role : [meta.target_role];
        if (!roles.map(normText).includes(normText(user.uloga))) return false;
    }

    // 4. MATRICA PRAVILA OBAVJEŠTENJA PO KORISNIKU (ima prioritet iznad dozvola modula!)
    // Ako je admin u matrici stavio kvačicu OFF -> korisnik NE vidi obavijest bez obzira što ima pristup modulu!
    // Ako je admin u matrici stavio kvačicu ON -> korisnik VIDI ovu kategoriju obavijesti!
    if (praviloKorisnika && typeof praviloKorisnika[kategorija] === 'boolean') {
        return praviloKorisnika[kategorija];
    }

    // 5. Podrazumijevano (ako za korisnika nije postavljena posebna matrica):
    if (user.uloga === 'superadmin' || user.uloga === 'admin') {
        return true;
    }

    const dozvole = Array.isArray(user.dozvole) ? user.dozvole : [];
    if (meta.target_permission) {
        return dozvole.includes(meta.target_permission);
    }

    const moduli = odrediModuleNotifikacije(log);
    if (moduli.length === 0) return false;
    return moduli.some((m) => daLiKorisnikImaDozvoluZaModul(user, m));
};

export const daLiKorisnikMozeOdobriti = (approvalType, user, pravilaMapaOverride = null) => {
    if (!user || !approvalType) return false;
    const pravilo = getPraviloKorisnika(user, pravilaMapaOverride);

    if (approvalType === 'ZAHTJEV_ODMOR') {
        if (pravilo && typeof pravilo.HR_ODMOR === 'boolean') return pravilo.HR_ODMOR;
        if (user.uloga === 'superadmin' || user.uloga === 'admin') return true;
        return (user.dozvole || []).includes('HR Dashboard');
    }
    if (approvalType === 'REKLAMACIJA') {
        if (pravilo && typeof pravilo.REKLAMACIJE === 'boolean') return pravilo.REKLAMACIJE;
        if (user.uloga === 'superadmin' || user.uloga === 'admin') return true;
        return (user.dozvole || []).includes('Reklamacije i Povrati');
    }
    if (approvalType === 'ODOBRENJE_PONUDE') {
        if (pravilo && typeof pravilo.PONUDE_ODOBRENJE === 'boolean') return pravilo.PONUDE_ODOBRENJE;
        if (user.uloga === 'superadmin' || user.uloga === 'admin') return true;
        return (user.dozvole || []).includes('Ponude');
    }
    return false;
};

export const izvuciEntiteteNotifikacije = (log) => {
    const { cleanDetalji, meta } = parsirajMetapodatkeNotifikacije(log);
    const tekst = `${log?.akcija || ''} ${cleanDetalji || ''}`;

    const findAll = (regex) => {
        const res = [];
        let m;
        const r = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : regex.flags + 'g');
        while ((m = r.exec(tekst)) !== null) {
            const cleaned = m[0].replace(/[.,;:!?)]+$/, '');
            if (cleaned && !res.includes(cleaned)) res.push(cleaned);
        }
        return res;
    };

    const ponude = findAll(/\bPON-[A-Za-z0-9_-]+/g);
    const nalozi = findAll(/\bRN-[A-Za-z0-9_-]+/g);
    const otpremnice = findAll(/\bOTP-[A-Za-z0-9_-]+/g);
    const racuni = findAll(/\bRAC-[A-Za-z0-9_-]+/g);
    const kase = findAll(/\bKASA-[A-Za-z0-9_-]+/g);
    const paketi = findAll(/\b(?:PK|PAK|PAKET)-[A-Za-z0-9_-]+/gi);
    const trupci = findAll(/\bTR-[A-Za-z0-9_-]+/g);
    const customTestIds = findAll(/\b(?:QA|E2E)[A-Za-z0-9_-]{3,}/g);

    const paketMatch = cleanDetalji.match(/paket[a]?\s+([A-Za-z0-9_-]{3,})/i);
    if (paketMatch && paketMatch[1] && !paketi.includes(paketMatch[1])) paketi.push(paketMatch[1]);
    const ponudaMatch = cleanDetalji.match(/ponud[aei]\s+([A-Za-z0-9_-]{3,})/i);
    if (ponudaMatch && ponudaMatch[1] && !ponude.includes(ponudaMatch[1])) ponude.push(ponudaMatch[1]);
    const rnMatch = cleanDetalji.match(/(?:radni\s+nalog|nalog)\s+([A-Za-z0-9_-]{3,})/i);
    if (rnMatch && rnMatch[1] && !nalozi.includes(rnMatch[1])) nalozi.push(rnMatch[1]);

    const entityId = meta.entity_id || ponude[0] || nalozi[0] || otpremnice[0] || racuni[0] || paketi[0] || trupci[0] || kase[0] || customTestIds[0] || null;
    const allTokens = Array.from(new Set([
        ...(meta.entity_id ? [String(meta.entity_id)] : []),
        ...(meta.rn_id ? [String(meta.rn_id)] : []),
        ...(meta.paket_id ? [String(meta.paket_id)] : []),
        ...ponude, ...nalozi, ...otpremnice, ...racuni, ...paketi, ...trupci, ...kase, ...customTestIds,
    ].filter((t) => t && t.length >= 3)));

    let approvalType = meta.approval_type || null;
    const akc = String(log?.akcija || '').toUpperCase();
    if (!approvalType) {
        if (akc === 'TRAŽI_ODOBRENJE_PONUDE') approvalType = 'ODOBRENJE_PONUDE';
        else if (akc === 'NOVA_REKLAMACIJA') approvalType = 'REKLAMACIJA';
        else if (akc === 'ZAHTJEV_ODMOR') approvalType = 'ZAHTJEV_ODMOR';
    }

    return {
        ponudaId: (meta.entity_type === 'ponuda' && meta.entity_id) || ponude[0] || null,
        rnId: meta.rn_id || nalozi[0] || null,
        otpremnicaId: otpremnice[0] || null,
        racunId: racuni[0] || null,
        paketId: meta.paket_id || paketi[0] || null,
        trupacId: trupci[0] || null,
        kasaId: kase[0] || null,
        zahtjevId: meta.approval_type === 'ZAHTJEV_ODMOR' || meta.entity_type === 'zahtjev_odsustva' ? (meta.approval_id || meta.entity_id || null) : null,
        reklamacijaId: meta.approval_type === 'REKLAMACIJA' || meta.entity_type === 'reklamacija' ? (meta.approval_id || null) : null,
        radnikIme: meta.radnik_ime || meta.target_user || null,
        primaryId: entityId,
        allTokens,
        approvalType,
        meta,
        cleanDetalji,
    };
};

const getReadStorageKey = (user) => {
    const idPart = normText(user?.id || user?.username || user?.ime_prezime || 'anon').replace(/[^a-z0-9_-]/g, '_');
    return `erp_notif_read_${idPart}`;
};

export const getLokalnoProcitaneIds = (user) => {
    if (typeof window === 'undefined' || !user) return new Set();
    try {
        const raw = localStorage.getItem(getReadStorageKey(user));
        const parsed = raw ? JSON.parse(raw) : [];
        return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
    } catch (e) {
        return new Set();
    }
};

export const oznaciLokalnoProcitano = (user, ids = []) => {
    if (typeof window === 'undefined' || !user || !ids.length) return;
    try {
        const current = getLokalnoProcitaneIds(user);
        ids.forEach((id) => current.add(String(id)));
        const trimmed = Array.from(current).slice(-400);
        localStorage.setItem(getReadStorageKey(user), JSON.stringify(trimmed));
    } catch (e) {}
};

export const daLiJeProcitanoZaKorisnika = (log, user) => {
    if (!log) return true;
    if (log.pregledano === true) return true;
    const lokalne = getLokalnoProcitaneIds(user);
    return lokalne.has(String(log.id));
};

export const oznaciNotifikacijuProcitanom = async (notif, user) => {
    if (!notif?.id) return { error: null };
    const isAdminOrSuper = user?.uloga === 'superadmin' || user?.uloga === 'admin';
    const isPersonal = daLiJeLicnaNotifikacijaZaKorisnika(notif, user);
    const sviIds = Array.isArray(notif._duplikatIds) && notif._duplikatIds.length > 0 ? notif._duplikatIds : [notif.id];

    oznaciLokalnoProcitano(user, sviIds);

    let error = null;
    if (isAdminOrSuper || isPersonal) {
        const res = await supabase.from('sistem_audit_log').update({ pregledano: true }).in('id', sviIds);
        error = res.error || null;
    }

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('notifikacije_updated'));
    }
    return { error };
};

export const oznaciNotifikacijeProcitanim = async (notifs, user) => {
    if (!Array.isArray(notifs) || notifs.length === 0) return { error: null };
    const isAdminOrSuper = user?.uloga === 'superadmin' || user?.uloga === 'admin';

    oznaciLokalnoProcitano(user, notifs.map((n) => n.id));

    const dbIds = notifs
        .filter((n) => isAdminOrSuper || daLiJeLicnaNotifikacijaZaKorisnika(n, user))
        .map((n) => n.id);

    let error = null;
    if (dbIds.length > 0) {
        const res = await supabase.from('sistem_audit_log').update({ pregledano: true }).in('id', dbIds);
        error = res.error || null;
    }

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('notifikacije_updated'));
    }
    return { error };
};

export const ucitajNotifikacijeZaKorisnika = async (user, modulIme = null, { includeRead = false, limit = 60 } = {}) => {
    if (!user || (!user.ime_prezime && !user.username)) return [];

    const [pravilaMapa, logRes] = await Promise.all([
        ucitajPravilaNotifikacija(false),
        (() => {
            let query = supabase
                .from('sistem_audit_log')
                .select('*')
                .order('vrijeme', { ascending: false })
                .limit(180);
            if (!includeRead) query = query.eq('pregledano', false);
            return query;
        })(),
    ]);

    const { data, error } = logRes;
    if (error || !Array.isArray(data)) return [];

    const filtered = data.filter((log) => {
        if (!daLiJeNotifikacijaZaKorisnika(log, user, pravilaMapa)) return false;
        if (modulIme && !daLiPripadaModulu(log, modulIme)) return false;
        if (!includeRead && daLiJeProcitanoZaKorisnika(log, user)) return false;
        return true;
    });

    return deduplicirajNotifikacije(filtered).slice(0, limit);
};

export const posaljiNotifikaciju = async ({ korisnik, akcija, detalji, nivo_alarma = 'INFO', meta = null, pregledano = null }) => {
    const pol = getCachedPolitikaNotifikacija();
    const imaTarget = Boolean(meta?.target_user || meta?.target_username);
    const tempLog = { korisnik, akcija, detalji: formatirajMetapodatkeNotifikacije(detalji, meta), nivo_alarma };
    const kat = odrediKategorijuNotifikacije(tempLog);
    const konfigNivo = pol?.dogadjaji?.[kat]?.nivo;
    const finalNivo = (nivo_alarma === 'INFO' && !imaTarget) ? 'INFO' : (konfigNivo || nivo_alarma);

    const defaultPregledano = pregledano !== null ? Boolean(pregledano) : (finalNivo === 'INFO' && !imaTarget);
    const payload = {
        korisnik: korisnik || 'Sistem',
        akcija,
        detalji: tempLog.detalji,
        nivo_alarma: finalNivo,
        pregledano: defaultPregledano,
        vrijeme: new Date().toISOString(),
    };
    const res = await supabase.from('sistem_audit_log').insert([payload]).select('*');
    if (typeof window !== 'undefined' && !res.error) {
        window.dispatchEvent(new CustomEvent('notifikacije_updated'));
    }
    return res;
};

/**
 * Automatski označava sva povezana nepročitana obavještenja / zahtjeve kao pročitana (pregledano: true)
 * čim korisnik odobri, odbije ili riješi problem (bilo iz modula ili iz modala obavještenja).
 */
export const oznacPovezaneNotifikacijeRijesenim = async ({ akcije = [], tokeni = [] } = {}) => {
    try {
        const cleanTokens = Array.from(new Set((tokeni || []).map((t) => String(t || '').trim().toLowerCase()).filter((t) => t.length >= 2)));
        if (!akcije.length && !cleanTokens.length) return { count: 0 };

        let query = supabase
            .from('sistem_audit_log')
            .select('id, akcija, detalji')
            .eq('pregledano', false)
            .order('vrijeme', { ascending: false })
            .limit(120);

        if (akcije.length > 0) {
            query = query.in('akcija', akcije);
        }

        const { data } = await query;
        const matchedIds = (data || [])
            .filter((row) => {
                if (cleanTokens.length === 0) return true;
                const haystack = `${row.akcija || ''} ${row.detalji || ''}`.toLowerCase();
                return cleanTokens.some((tok) => haystack.includes(tok));
            })
            .map((r) => r.id);

        if (matchedIds.length > 0) {
            await supabase.from('sistem_audit_log').update({ pregledano: true }).in('id', matchedIds);
            if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('notifikacije_updated'));
            }
        }
        return { count: matchedIds.length };
    } catch (e) {
        return { count: 0 };
    }
};
