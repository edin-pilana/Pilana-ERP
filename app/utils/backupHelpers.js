"use client";
import { supabase, SUPABASE_URL, PRIMARY_SUPABASE_URL, PRIMARY_SUPABASE_ANON_KEY } from './supabaseClient';
import { toLocalIso, prikazDatumaBHS, formatBrojBHS, escapeHtml } from './dateHelpers';

// Kompletnih 33 tabela Pilana-ERP sistema poredanih po redoslijedu zavisnosti (Master šifarnici -> Operativa -> Logovi)
export const ERP_BACKUP_TABLES = [
    { name: 'postavke_firme', pk: 'id', label: 'Postavke firme' },
    { name: 'postavke_izvjestaja', pk: 'id', label: 'Postavke izvještaja' },
    { name: 'brending', pk: 'id', label: 'Brending i logotipi' },
    { name: 'ui_postavke', pk: 'modul_ime', label: 'Sistemske i UI postavke' },
    { name: 'sumarije', pk: 'id', label: 'Šumarije' },
    { name: 'podruznice', pk: 'id', label: 'Podružnice šumarija' },
    { name: 'vrste_drveta', pk: 'id', label: 'Vrste drveta' },
    { name: 'klase_trupaca', pk: 'id', label: 'Klase trupaca' },
    { name: 'cjenovnik_trupaca', pk: 'id', label: 'Cjenovnik trupaca' },
    { name: 'prevoznici', pk: 'id', label: 'Prevoznici' },
    { name: 'masine', pk: 'id', label: 'Mašine i kapaciteti' },
    { name: 'master_oznake', pk: 'id', label: 'Master oznake obrade' },
    { name: 'blagajna_kategorije', pk: 'id', label: 'Kategorije blagajne' },
    { name: 'kalendar_izuzeci', pk: 'datum', label: 'Radni kalendar i praznici' },
    { name: 'katalog_proizvoda', pk: 'sifra', label: 'Katalog proizvoda' },
    { name: 'tehnologija_katalog', pk: 'id', label: 'Tehnološki procesi (BOM)' },
    { name: 'kupci', pk: 'id', label: 'Kupci i rabati' },
    { name: 'radnici', pk: 'id', label: 'Radnici i ovlaštenja' },
    { name: 'ponude', pk: 'id', label: 'Ponude' },
    { name: 'radni_nalozi', pk: 'id', label: 'Radni nalozi' },
    { name: 'raspored_proizvodnje', pk: 'id', label: 'Planiranje proizvodnje' },
    { name: 'trupci', pk: 'id', label: 'Prijem i krojenje trupaca' },
    { name: 'prorez_log', pk: 'id', label: 'Evidencija proreza' },
    { name: 'dnevnik_masine', pk: 'id', label: 'Dnevnik rada i zastoja' },
    { name: 'paketi', pk: 'id', label: 'Paketi (prorez, dorada, lager)' },
    { name: 'otpremnice', pk: 'id', label: 'Otpremnice' },
    { name: 'racuni', pk: 'id', label: 'Računi / Fakture' },
    { name: 'blagajna', pk: 'id', label: 'Blagajna i uplate' },
    { name: 'reklamacije', pk: 'id', label: 'Reklamacije i povrati' },
    { name: 'aktivni_radnici', pk: 'id', label: 'Aktivne prijave u pogonu' },
    { name: 'radni_sati', pk: 'id', label: 'Radni sati (Kiosk / HR)' },
    { name: 'zahtjevi_odsustva', pk: 'id', label: 'Godišnji odmori i odsustva' },
    { name: 'sistem_audit_log', pk: 'id', label: 'Audit log i obavještenja' },
];

export const BACKUP_HEARTBEAT_KEY = 'backup_heartbeat';
const IDB_NAME = 'pilana_erp_backup_idb';
const IDB_STORE = 'handles';
const IDB_HANDLE_KEY = 'live_backup_dir_handle';

// ==========================================
// 1. INDEXED-DB ČUVANJE FOLDERA NA ODABRANOM KOMPJUTERU
// ==========================================
const openBackupIdb = () => new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) return reject(new Error('IndexedDB nije dostupan'));
    const req = window.indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
        }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
});

export const sacuvajFolderHandleLokalno = async (dirHandle) => {
    const db = await openBackupIdb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(dirHandle, IDB_HANDLE_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
    });
};

export const ucitajFolderHandleLokalno = async () => {
    try {
        const db = await openBackupIdb();
        return await new Promise((resolve) => {
            const tx = db.transaction(IDB_STORE, 'readonly');
            const req = tx.objectStore(IDB_STORE).get(IDB_HANDLE_KEY);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => resolve(null);
        });
    } catch (e) {
        return null;
    }
};

export const obrisiFolderHandleLokalno = async () => {
    try {
        const db = await openBackupIdb();
        await new Promise((resolve) => {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            tx.objectStore(IDB_STORE).delete(IDB_HANDLE_KEY);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
        });
    } catch (e) {}
};

export const daLiPreglednikPodrzavaLiveFolder = () =>
    typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

export const detektujCloudTipFoldera = (folderName = '') => {
    const n = String(folderName || '').toLowerCase();
    if (n.includes('onedrive')) return 'OneDrive Live';
    if (n.includes('google') || n.includes('gdrive') || n.includes('my drive') || n.includes('moj disk')) return 'Google Drive Live';
    if (n.includes('dropbox')) return 'Dropbox Live';
    return 'Lokalni / Cloud Sync Folder';
};

// ==========================================
// 2. SHA-256 INTEGRITET I KOMPLETNO ČITANJE SVIH 33 TABELA (BEZ LIMITA OD 1000 REDOVA)
// ==========================================
const izracunajSha256 = async (tekst) => {
    try {
        if (typeof window !== 'undefined' && window.crypto?.subtle) {
            const buf = new TextEncoder().encode(tekst);
            const hashBuf = await window.crypto.subtle.digest('SHA-256', buf);
            return Array.from(new Uint8Array(hashBuf)).map((b) => b.toString(16).padStart(2, '0')).join('');
        }
    } catch (e) {}
    return `len_${tekst.length}`;
};

const procitajCijeluTabelu = async (tableName) => {
    const pageSize = 1000;
    let from = 0;
    const allRows = [];
    while (true) {
        const { data, error } = await supabase
            .from(tableName)
            .select('*')
            .range(from, from + pageSize - 1);
        if (error) throw new Error(`Tabela ${tableName}: ${error.message}`);
        const chunk = Array.isArray(data) ? data : [];
        allRows.push(...chunk);
        if (chunk.length < pageSize) break;
        from += pageSize;
        if (from > 250000) break; // sigurnosna kočnica
    }
    return allRows;
};

export const kreirajKompletanBackupSnapshot = async ({
    izvor = 'Ručni Backup',
    racunarNaziv = '',
    onProgress = null,
} = {}) => {
    const tabelePodaci = {};
    const statistikaTabela = {};
    let ukupnoZapisa = 0;
    const greske = [];

    for (let i = 0; i < ERP_BACKUP_TABLES.length; i++) {
        const tbl = ERP_BACKUP_TABLES[i];
        if (onProgress) {
            onProgress({
                korak: i + 1,
                ukupno: ERP_BACKUP_TABLES.length,
                tabela: tbl.label,
                procenat: Math.round(((i + 1) / ERP_BACKUP_TABLES.length) * 100),
            });
        }
        try {
            const rows = await procitajCijeluTabelu(tbl.name);
            tabelePodaci[tbl.name] = rows;
            statistikaTabela[tbl.name] = rows.length;
            ukupnoZapisa += rows.length;
        } catch (err) {
            tabelePodaci[tbl.name] = [];
            statistikaTabela[tbl.name] = 0;
            greske.push(err?.message || tbl.name);
        }
    }

    const sada = new Date();
    const danasIso = toLocalIso(sada);
    const racunar = racunarNaziv || (typeof window !== 'undefined' ? (localStorage.getItem('pilana_backup_pc_name') || 'Glavni Računar') : 'Server');
    const rawPayload = JSON.stringify(tabelePodaci);
    const sha256 = await izracunajSha256(rawPayload);

    return {
        sistem: 'Pilana-ERP',
        verzija_backupa: '2.0',
        kreirano_iso: sada.toISOString(),
        datum_iso: danasIso,
        datum_bhs: prikazDatumaBHS(danasIso),
        vrijeme_bhs: sada.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        izvor,
        racunar,
        izvor_baza_url: SUPABASE_URL,
        ukupno_tabela: ERP_BACKUP_TABLES.length,
        ukupno_zapisa: ukupnoZapisa,
        velicina_bajta: rawPayload.length,
        sha256,
        upozorenja: greske,
        statistika_tabela: statistikaTabela,
        shema_kljuceva: Object.fromEntries(ERP_BACKUP_TABLES.map((t) => [t.name, t.pk])),
        tabele: tabelePodaci,
    };
};

// ==========================================
// 3. GENERATOR KOMPLETNOG POSTGRES / SUPABASE SQL FAJLA (ZA NOVU PRAZNU BAZU!)
// ==========================================
const sqlLiteral = (val) => {
    if (val === null || val === undefined) return 'NULL';
    if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
    if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'NULL';
    if (Array.isArray(val) || typeof val === 'object') {
        const jsonStr = JSON.stringify(val).replace(/'/g, "''");
        return `'${jsonStr}'::jsonb`;
    }
    return `'${String(val).replace(/'/g, "''")}'`;
};

const inferPgType = (colName, rows, pkCol) => {
    let nonNull = null;
    for (const r of rows) {
        if (r && r[colName] !== null && r[colName] !== undefined) {
            nonNull = r[colName];
            break;
        }
    }
    if (colName.endsWith('_jsonb') || (nonNull !== null && typeof nonNull === 'object')) return 'JSONB';
    if (typeof nonNull === 'boolean' || colName.startsWith('je_')) return 'BOOLEAN';
    if (typeof nonNull === 'number') {
        const allInts = rows.every((r) => r?.[colName] === null || r?.[colName] === undefined || Number.isInteger(r[colName]));
        if (colName === pkCol && allInts) return 'BIGINT GENERATED BY DEFAULT AS IDENTITY';
        return allInts ? 'BIGINT' : 'NUMERIC';
    }
    if (typeof nonNull === 'string') {
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(nonNull)) {
            return colName === pkCol ? 'UUID DEFAULT gen_random_uuid()' : 'UUID';
        }
        if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(nonNull)) return 'TIMESTAMPTZ';
    }
    return 'TEXT';
};

export const generisiKompletanSqlRestore = (snapshot) => {
    if (!snapshot?.tabele) return '-- Prazan snapshot';
    const lines = [
        '-- ============================================================================',
        `-- PILANA-ERP KOMPLETNI DISASTER-RECOVERY SQL BACKUP (${snapshot.datum_bhs} ${snapshot.vrijeme_bhs || ''})`,
        `-- Ukupno tabela: ${snapshot.ukupno_tabela} | Ukupno zapisa: ${snapshot.ukupno_zapisa} | SHA-256: ${snapshot.sha256}`,
        '-- UPUTSTVO ZA HITNI NASTAVAK RADA NA NOVOJ SUPABASE / POSTGRES BAZI:',
        '--   1. Otvorite novi Supabase projekat -> SQL Editor -> New Query',
        '--   2. Zalijepite ili učitajte ovaj .sql fajl i kliknite RUN',
        '--   3. U Pilana-ERP -> Podešavanja -> Backup & Oporavak unesite novi URL i Anon Key!',
        '-- ============================================================================',
        'BEGIN;',
        '',
    ];

    for (const tbl of ERP_BACKUP_TABLES) {
        const rows = Array.isArray(snapshot.tabele[tbl.name]) ? [...snapshot.tabele[tbl.name]] : [];
        if (tbl.name === 'trupci') {
            rows.sort((a, b) => (a?.parent_id ? 1 : 0) - (b?.parent_id ? 1 : 0));
        }
        lines.push(`-- Tabela: ${tbl.name} (${rows.length} zapisa)`);
        if (rows.length > 0) {
            const colSet = new Set();
            rows.forEach((r) => Object.keys(r || {}).forEach((k) => colSet.add(k)));
            const cols = Array.from(colSet);
            const colDefs = cols.map((c) => {
                const pgType = inferPgType(c, rows, tbl.pk);
                const pkSuffix = c === tbl.pk ? ' PRIMARY KEY' : '';
                return `    "${c}" ${pgType}${pkSuffix}`;
            });
            lines.push(`CREATE TABLE IF NOT EXISTS public."${tbl.name}" (\n${colDefs.join(',\n')}\n);`);
            if (tbl.name === 'ui_postavke' && cols.includes('modul_ime') && tbl.pk === 'modul_ime') {
                lines.push(`CREATE UNIQUE INDEX IF NOT EXISTS idx_ui_postavke_modul_ime ON public."ui_postavke" ("modul_ime");`);
            }

            const quotedCols = cols.map((c) => `"${c}"`).join(', ');
            const updateCols = cols.filter((c) => c !== tbl.pk);
            const conflictClause = updateCols.length > 0
                ? `ON CONFLICT ("${tbl.pk}") DO UPDATE SET ${updateCols.map((c) => `"${c}" = EXCLUDED."${c}"`).join(', ')}`
                : `ON CONFLICT ("${tbl.pk}") DO NOTHING`;

            for (const row of rows) {
                const vals = cols.map((c) => sqlLiteral(row?.[c])).join(', ');
                lines.push(`INSERT INTO public."${tbl.name}" (${quotedCols}) OVERRIDING SYSTEM VALUE VALUES (${vals}) ${conflictClause};`);
            }
        }
        lines.push('');
    }

    lines.push('COMMIT;');
    return lines.join('\n');
};

// ==========================================
// 4. GENERATOR SAMOSTALNOG OFFLINE HITNOG ERP PREGLEDNIKA (.HTML ZA ONEDRIVE / GOOGLE DRIVE)
// ==========================================
export const generisiOfflineEmergencyHtml = (snapshot) => {
    const t = snapshot?.tabele || {};
    const safeData = {
        meta: {
            datum: snapshot?.datum_bhs || '',
            vrijeme: snapshot?.vrijeme_bhs || '',
            racunar: snapshot?.racunar || '',
            ukupnoZapisa: snapshot?.ukupno_zapisa || 0,
            sha256: String(snapshot?.sha256 || '').slice(0, 16),
        },
        kupci: t.kupci || [],
        racuni: t.racuni || [],
        ponude: t.ponude || [],
        radni_nalozi: t.radni_nalozi || [],
        paketi: t.paketi || [],
        trupci: t.trupci || [],
        otpremnice: t.otpremnice || [],
        blagajna: t.blagajna || [],
        radnici: (t.radnici || []).map((r) => ({ id: r.id, ime_prezime: r.ime_prezime, uloga: r.uloga })),
    };

    const jsonEmbedded = JSON.stringify(safeData).replace(/<\//g, '<\\/');

    return `<!DOCTYPE html>
<html lang="bs">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Pilana-ERP — Hitni Offline Pregled Baze (${escapeHtml(safeData.meta.datum)})</title>
<style>
  * { box-sizing: border-box; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
  body { margin: 0; background: #0b1120; color: #e2e8f0; padding: 20px; }
  .wrap { max-width: 1320px; margin: 0 auto; }
  .top { background: #111827; border: 1px solid #1e293b; border-left: 5px solid #10b981; border-radius: 16px; padding: 18px 22px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 16px; }
  .badge { background: rgba(16,185,129,0.15); color: #34d399; border: 1px solid rgba(16,185,129,0.4); padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 800; text-transform: uppercase; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; margin-bottom: 16px; }
  .kpi { background: #111827; border: 1px solid #1e293b; border-radius: 14px; padding: 14px; }
  .kpi span { font-size: 10px; text-transform: uppercase; color: #94a3b8; font-weight: 800; display: block; }
  .kpi b { font-size: 20px; color: #f8fafc; margin-top: 4px; display: block; }
  .bar { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; align-items: center; }
  .tab { background: #1e293b; color: #cbd5e1; border: 1px solid #334155; padding: 9px 14px; border-radius: 10px; font-size: 11px; font-weight: 800; text-transform: uppercase; cursor: pointer; }
  .tab.active { background: #2563eb; color: #fff; border-color: #60a5fa; }
  .search { flex: 1; min-width: 220px; background: #0f172a; border: 1px solid #334155; color: #fff; padding: 10px 14px; border-radius: 10px; font-size: 13px; }
  .card { background: #111827; border: 1px solid #1e293b; border-radius: 16px; overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th { background: #1e293b; color: #94a3b8; text-transform: uppercase; font-size: 10px; text-align: left; padding: 10px 12px; }
  td { padding: 9px 12px; border-bottom: 1px solid #1e293b; color: #e2e8f0; }
  tr:hover td { background: rgba(37,99,235,0.08); }
  @media print { body { background: #fff; color: #000; padding: 0; } .bar, .print-hide { display: none !important; } .top, .kpi, .card { background: #fff; border-color: #cbd5e1; color: #000; } th { background: #f1f5f9; color: #000; } td, .kpi b { color: #000; } }
</style>
</head>
<body>
<div class="wrap">
  <div class="top">
    <div>
      <span class="badge">🛡️ HITNI OFFLINE ERP BACKUP (RADI BEZ INTERNETA I SERVERA)</span>
      <h1 style="margin:8px 0 4px 0;font-size:20px;">PILANA-ERP — Rezervni Preglednik Podataka</h1>
      <div style="font-size:12px;color:#94a3b8;">Stanje baze na dan: <b style="color:#fff">${escapeHtml(safeData.meta.datum)} ${escapeHtml(safeData.meta.vrijeme)}</b> &bull; Računar: <b>${escapeHtml(safeData.meta.racunar)}</b> &bull; Ukupno zapisa: <b>${safeData.meta.ukupnoZapisa}</b></div>
    </div>
    <button class="tab print-hide" onclick="window.print()" style="background:#059669;color:#fff;border-color:#10b981;">🖨️ Štampaj / PDF</button>
  </div>
  <div class="kpis" id="kpis"></div>
  <div class="bar">
    <button class="tab active" data-tab="racuni">🧾 Računi</button>
    <button class="tab" data-tab="kupci">🤝 Kupci</button>
    <button class="tab" data-tab="ponude">📄 Ponude</button>
    <button class="tab" data-tab="radni_nalozi">⚙️ Radni Nalozi</button>
    <button class="tab" data-tab="paketi">📦 Lager Paketa</button>
    <button class="tab" data-tab="otpremnice">🚚 Otpremnice</button>
    <button class="tab" data-tab="trupci">🌲 Trupci</button>
    <button class="tab" data-tab="blagajna">💶 Blagajna</button>
    <input class="search" id="q" placeholder="Pretraži po kupcu, broju dokumenta, paketu, datumu..." />
  </div>
  <div class="card"><table id="tbl"><thead></thead><tbody></tbody></table></div>
</div>
<script>
const DB = ${jsonEmbedded};
const fmt = (n, d=2) => Number(n||0).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
const lagerM3 = (DB.paketi||[]).filter(p => !p.otpremnica_id && !['ISPORUČENO','ISPORUCENO','POTROŠENO_U_DORADI'].includes(String(p.status||'').toUpperCase())).reduce((s,p)=>s+(parseFloat(p.kolicina_final||0)||0),0);
const faktKM = (DB.racuni||[]).reduce((s,r)=>s+(parseFloat(r.ukupno_sa_pdv||0)||0)*(String(r.valuta||'KM').toUpperCase()==='EUR'?1.95583:1),0);
const uplateKM = (DB.blagajna||[]).filter(b=>b.tip==='ULAZ').reduce((s,b)=>s+(parseFloat(b.iznos||0)||0),0);
document.getElementById('kpis').innerHTML = [
  ['Kupaca u bazi', (DB.kupci||[]).length],
  ['Računa (ukupno KM)', fmt(faktKM) + ' KM'],
  ['Uplate blagajne', fmt(uplateKM) + ' KM'],
  ['Aktivni lager paketa', fmt(lagerM3, 3) + ' m³'],
  ['Radnih naloga', (DB.radni_nalozi||[]).length],
  ['Trupaca u evidenciji', (DB.trupci||[]).length]
].map(([l,v]) => '<div class="kpi"><span>'+l+'</span><b>'+v+'</b></div>').join('');

const COLS = {
  racuni: [['ID','id'],['Datum','datum'],['Kupac','kupac_naziv'],['Ukupno sa PDV','ukupno_sa_pdv'],['Valuta','valuta'],['Status','status']],
  kupci: [['ID','id'],['Naziv','naziv'],['PDV Broj','pdv_broj'],['Adresa','adresa']],
  ponude: [['ID','id'],['Datum','datum'],['Kupac','kupac_naziv'],['Ukupno sa PDV','ukupno_sa_pdv'],['Valuta','valuta'],['Status','status']],
  radni_nalozi: [['ID','id'],['Datum','datum'],['Kupac','kupac_naziv'],['Rok','rok_isporuke'],['Status','status']],
  paketi: [['Paket ID','paket_id'],['Proizvod','naziv_proizvoda'],['Dimenzije',r=>(r.debljina||'')+'x'+(r.sirina||'')+'x'+(r.duzina||'')],['m³','kolicina_final'],['Status','status'],['Nalog','rn_id']],
  otpremnice: [['ID','id'],['Datum','datum'],['Kupac','kupac_naziv'],['Vozač','vozac'],['Registracija','registracija'],['Status','status']],
  trupci: [['Broj','broj_trupca'],['Datum','datum_prijema'],['Šumarija','sumarija'],['Vrsta','vrsta'],['Klasa','klasa'],['m³','zapremina'],['Status','status']],
  blagajna: [['Datum','datum'],['Tip','tip'],['Kategorija','kategorija'],['Iznos KM','iznos'],['Opis','opis'],['Račun','racun_id']]
};
let cur = 'racuni';
function render() {
  const q = (document.getElementById('q').value || '').toLowerCase();
  const cols = COLS[cur] || [];
  const rows = (DB[cur] || []).filter(r => !q || JSON.stringify(r).toLowerCase().includes(q)).slice(0, 1000);
  document.querySelector('#tbl thead').innerHTML = '<tr>' + cols.map(c => '<th>'+c[0]+'</th>').join('') + '</tr>';
  document.querySelector('#tbl tbody').innerHTML = rows.map(r => '<tr>' + cols.map(c => {
    const v = typeof c[1] === 'function' ? c[1](r) : (r[c[1]] ?? '');
    return '<td>' + String(v).replace(/</g,'&lt;') + '</td>';
  }).join('') + '</tr>').join('') || '<tr><td colspan="'+cols.length+'">Nema zapisa za prikaz.</td></tr>';
}
document.querySelectorAll('.tab[data-tab]').forEach(btn => btn.onclick = () => {
  document.querySelectorAll('.tab[data-tab]').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  cur = btn.dataset.tab;
  render();
});
document.getElementById('q').oninput = render;
render();
</script>
</body>
</html>`;
};

// ==========================================
// 5. LIVE SYNC I DNEVNI BACKUP DIREKTNO U ODABRANI FOLDER (ONEDRIVE / GOOGLE DRIVE / LOKALNI DISK)
// ==========================================
const upisiFajlUFolder = async (dirHandle, fileName, content) => {
    const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();
};

export const poveziLiveBackupFolder = async () => {
    if (!daLiPreglednikPodrzavaLiveFolder()) {
        return { ok: false, reason: 'unsupported' };
    }
    try {
        const dirHandle = await window.showDirectoryPicker({
            id: 'pilana_erp_live_backup',
            mode: 'readwrite',
        });
        await sacuvajFolderHandleLokalno(dirHandle);
        return {
            ok: true,
            folderName: dirHandle.name,
            cloudType: detektujCloudTipFoldera(dirHandle.name),
            handle: dirHandle,
        };
    } catch (err) {
        if (err?.name === 'AbortError') return { ok: false, reason: 'cancelled' };
        return { ok: false, reason: err?.message || 'picker_error' };
    }
};

export const provjeriStatusPovezanogFoldera = async () => {
    const handle = await ucitajFolderHandleLokalno();
    if (!handle) return { connected: false, permission: 'none', folderName: null, cloudType: null };
    try {
        const perm = handle.queryPermission ? await handle.queryPermission({ mode: 'readwrite' }) : 'granted';
        return {
            connected: true,
            permission: perm,
            folderName: handle.name,
            cloudType: detektujCloudTipFoldera(handle.name),
            handle,
        };
    } catch (e) {
        return { connected: false, permission: 'none', folderName: null, cloudType: null };
    }
};

export const zatraziDozvoluZaPovezaniFolder = async () => {
    const handle = await ucitajFolderHandleLokalno();
    if (!handle) return { ok: false, reason: 'no_handle' };
    try {
        const perm = handle.requestPermission ? await handle.requestPermission({ mode: 'readwrite' }) : 'granted';
        return { ok: perm === 'granted', permission: perm, folderName: handle.name };
    } catch (e) {
        return { ok: false, reason: e?.message };
    }
};

export const evidentirajBackupHeartbeat = async (info) => {
    try {
        const { data: existing } = await supabase
            .from('ui_postavke')
            .select('postavke_jsonb')
            .eq('modul_ime', BACKUP_HEARTBEAT_KEY)
            .maybeSingle();
        const prev = (existing?.postavke_jsonb && typeof existing.postavke_jsonb === 'object') ? existing.postavke_jsonb : {};
        const historija = Array.isArray(prev.historija) ? prev.historija : [];
        const zapis = {
            vrijeme_iso: new Date().toISOString(),
            datum_bhs: prikazDatumaBHS(toLocalIso(new Date())),
            racunar: info.racunar || 'Glavni Računar',
            tip: info.tip || 'Live + Dnevni Sync',
            lokacija: info.lokacija || 'Lokalni disk / Cloud',
            ukupno_zapisa: info.ukupno_zapisa || 0,
            ukupno_tabela: info.ukupno_tabela || ERP_BACKUP_TABLES.length,
            sha256: String(info.sha256 || '').slice(0, 16),
        };
        const nextPayload = {
            zadnji_backup: zapis,
            historija: [zapis, ...historija].slice(0, 25),
        };
        await supabase
            .from('ui_postavke')
            .upsert([{ modul_ime: BACKUP_HEARTBEAT_KEY, postavke_jsonb: nextPayload }], { onConflict: 'modul_ime' });
    } catch (e) {}
};

export const izvrsiSyncUPovezaniFolder = async ({
    requestPermissionIfNeeded = false,
    forceDailyArchive = false,
    racunarNaziv = '',
    onProgress = null,
} = {}) => {
    const status = await provjeriStatusPovezanogFoldera();
    if (!status.connected || !status.handle) {
        return { ok: false, reason: 'not_connected' };
    }
    let perm = status.permission;
    if (perm !== 'granted' && requestPermissionIfNeeded && status.handle.requestPermission) {
        perm = await status.handle.requestPermission({ mode: 'readwrite' });
    }
    if (perm !== 'granted') {
        return { ok: false, reason: 'permission_needed', folderName: status.folderName };
    }

    const pcName = racunarNaziv || (typeof window !== 'undefined' ? (localStorage.getItem('pilana_backup_pc_name') || 'Odabrani Backup Računar') : 'Računar');
    const snapshot = await kreirajKompletanBackupSnapshot({
        izvor: `Live + Dnevni Sync (${status.folderName})`,
        racunarNaziv: pcName,
        onProgress,
    });

    const jsonContent = JSON.stringify(snapshot, null, 2);
    const sqlContent = generisiKompletanSqlRestore(snapshot);
    const htmlContent = generisiOfflineEmergencyHtml(snapshot);

    // 1. Uvijek ažuriraj LIVE fajlove (koje OneDrive / Google Drive odmah sinhronizuje u oblak!)
    await upisiFajlUFolder(status.handle, 'PILANA_LIVE_BACKUP_LATEST.json', jsonContent);
    await upisiFajlUFolder(status.handle, 'PILANA_KOMPLETNA_BAZA_RESTORE.sql', sqlContent);
    await upisiFajlUFolder(status.handle, 'PILANA_HITNI_OFFLINE_ERP.html', htmlContent);

    // 2. Jednom dnevno (ili na ručni zahtjev) snimi i trajnu dnevnu kopiju u podfolder Dnevni_Backupi/
    const danasIso = snapshot.datum_iso;
    const lastDailyKey = 'pilana_last_daily_backup_date';
    const vecSnimljenDanas = typeof window !== 'undefined' && localStorage.getItem(lastDailyKey) === danasIso;
    let snimljenDnevni = false;
    if (forceDailyArchive || !vecSnimljenDanas) {
        const dnevniDir = await status.handle.getDirectoryHandle('Dnevni_Backupi', { create: true });
        await upisiFajlUFolder(dnevniDir, `Pilana_Backup_${danasIso}.json`, jsonContent);
        if (typeof window !== 'undefined') {
            localStorage.setItem(lastDailyKey, danasIso);
            localStorage.setItem('pilana_last_live_sync_iso', snapshot.kreirano_iso);
        }
        snimljenDnevni = true;
    } else if (typeof window !== 'undefined') {
        localStorage.setItem('pilana_last_live_sync_iso', snapshot.kreirano_iso);
    }

    await evidentirajBackupHeartbeat({
        racunar: pcName,
        tip: snimljenDnevni ? 'Dnevni + Live Cloud Sync' : 'Live Cloud Sync',
        lokacija: `${status.cloudType} (${status.folderName})`,
        ukupno_zapisa: snapshot.ukupno_zapisa,
        ukupno_tabela: snapshot.ukupno_tabela,
        sha256: snapshot.sha256,
    });

    return {
        ok: true,
        folderName: status.folderName,
        cloudType: status.cloudType,
        snimljenDnevni,
        snapshot,
    };
};

// ==========================================
// 6. RUČNO PREUZIMANJE FAJLOVA (JSON / SQL / OFFLINE HTML)
// ==========================================
export const preuzmiFajl = (content, fileName, mimeType = 'application/json;charset=utf-8') => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 3000);
};

// ==========================================
// 7. RESTORE / OPORAVAK BAZE (U TRENUTNU ILI NOVU REZERVNU SUPABASE BAZU!)
// ==========================================
const upsertBatchPrekoRest = async ({ baseUrl, anonKey, tableName, pk, rows }) => {
    const cleanUrl = String(baseUrl || '').replace(/\/+$/, '');
    const endpoint = `${cleanUrl}/rest/v1/${tableName}?on_conflict=${encodeURIComponent(pk)}`;
    const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
            apikey: anonKey,
            Authorization: `Bearer ${anonKey}`,
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(rows),
    });
    if (!res.ok) {
        const errTxt = await res.text();
        throw new Error(`${tableName} (${res.status}): ${errTxt.slice(0, 180)}`);
    }
};

export const vratiBazuIzBackupa = async (
    snapshot,
    {
        odabraneTabele = null,
        targetUrl = '',
        targetAnonKey = '',
        onProgress = null,
    } = {}
) => {
    if (!snapshot?.tabele || typeof snapshot.tabele !== 'object') {
        throw new Error('Neispravan format backup fajla (nedostaje polje "tabele").');
    }

    const useCustomTarget = Boolean(targetUrl && targetUrl.startsWith('https://') && targetAnonKey && targetAnonKey.length > 30);
    const aktivneTabele = ERP_BACKUP_TABLES.filter((t) =>
        !odabraneTabele || odabraneTabele.includes(t.name)
    );

    let vracenoZapisa = 0;
    const izvjestaj = [];
    const greske = [];

    for (let i = 0; i < aktivneTabele.length; i++) {
        const tbl = aktivneTabele[i];
        const rawRows = Array.isArray(snapshot.tabele[tbl.name]) ? [...snapshot.tabele[tbl.name]] : [];
        if (onProgress) {
            onProgress({
                korak: i + 1,
                ukupno: aktivneTabele.length,
                tabela: tbl.label,
                procenat: Math.round(((i + 1) / aktivneTabele.length) * 100),
            });
        }
        if (rawRows.length === 0) {
            izvjestaj.push({ tabela: tbl.name, vraceno: 0 });
            continue;
        }

        // Za trupce obavezno prvo roditeljski trupci (parent_id == null) pa prekrojeni trupci
        if (tbl.name === 'trupci') {
            rawRows.sort((a, b) => (a?.parent_id ? 1 : 0) - (b?.parent_id ? 1 : 0));
        }

        const batchSize = 200;
        try {
            for (let b = 0; b < rawRows.length; b += batchSize) {
                const slice = rawRows.slice(b, b + batchSize);
                if (useCustomTarget) {
                    await upsertBatchPrekoRest({
                        baseUrl: targetUrl,
                        anonKey: targetAnonKey,
                        tableName: tbl.name,
                        pk: tbl.pk,
                        rows: slice,
                    });
                } else {
                    const { error } = await supabase
                        .from(tbl.name)
                        .upsert(slice, { onConflict: tbl.pk });
                    if (error) throw new Error(`${tbl.name}: ${error.message}`);
                }
            }
            vracenoZapisa += rawRows.length;
            izvjestaj.push({ tabela: tbl.name, vraceno: rawRows.length });
        } catch (err) {
            greske.push(err?.message || tbl.name);
        }
    }

    return {
        ok: greske.length === 0,
        vracenoZapisa,
        brojTabela: izvjestaj.length,
        greske,
        izvjestaj,
    };
};

// ==========================================
// 8. PRENOSIVI WINDOWS AGENT (.BAT INSTALATER ZA BILO KOJI ODABRANI KOMPJUTER — RADI I KAD JE PREGLEDNIK ZATVOREN!)
// ==========================================
export const preuzmiWindowsAutomatskiBackupAgent = (defaultPcName = 'Pilana-Glavni-PC') => {
    const tablesJson = JSON.stringify(ERP_BACKUP_TABLES.map((t) => ({ name: t.name, pk: t.pk })));
    const batLines = [
        '@echo off',
        'chcp 65001 >nul',
        'title PILANA-ERP Automatski Dnevni + Cloud Live Backup Instalater',
        'echo ============================================================================',
        'echo   PILANA-ERP — PODESAVANJE AUTOMATSKOG DNEVNOG I CLOUD LIVE BACKUPA',
        'echo   (Radi automatski u pozadini na ovom kompjuteru cak i kad je Chrome ugasen)',
        'echo ============================================================================',
        'echo.',
        'where node >nul 2>nul',
        'if %ERRORLEVEL% NEQ 0 (',
        '    echo [GRESKA] Node.js nije instaliran na ovom racunaru! Instalirajte sa https://nodejs.org pa pokrenite ponovo.',
        '    pause',
        '    exit /b 1',
        ')',
        '',
        'set "DEFAULT_DIR=%USERPROFILE%\\OneDrive\\Pilana-ERP-Backup"',
        'if not exist "%USERPROFILE%\\OneDrive" set "DEFAULT_DIR=%USERPROFILE%\\Pilana-ERP-Backup"',
        'echo Predlozeni primarni folder (OneDrive / Lokalno): %DEFAULT_DIR%',
        'set /p "TARGET_DIR=Unesite putanju foldera (ili pritisnite ENTER za predlozeni): "',
        'if "%TARGET_DIR%"=="" set "TARGET_DIR=%DEFAULT_DIR%"',
        'echo.',
        'set /p "CLOUD2_DIR=Opciono: Drugi Cloud folder (npr. G:\\My Drive\\Pilana-ERP-Backup za Google Drive, ili ENTER za preskok): "',
        '',
        'if not exist "%TARGET_DIR%" mkdir "%TARGET_DIR%"',
        'if not exist "%TARGET_DIR%\\Dnevni_Backupi" mkdir "%TARGET_DIR%\\Dnevni_Backupi"',
        'set "AGENT_DIR=%USERPROFILE%\\.pilana-erp-backup-agent"',
        'if not exist "%AGENT_DIR%" mkdir "%AGENT_DIR%"',
        '',
        '(',
        'echo {',
        `echo   "supabaseUrl": "${PRIMARY_SUPABASE_URL}",`,
        `echo   "supabaseKey": "${PRIMARY_SUPABASE_ANON_KEY}",`,
        'echo   "primaryDir": "%TARGET_DIR:\\=\\\\%",',
        'echo   "secondaryCloudDir": "%CLOUD2_DIR:\\=\\\\%",',
        `echo   "pcName": "%COMPUTERNAME% (${defaultPcName.replace(/"/g, '')})",`,
        'echo   "keepDays": 90',
        'echo }',
        ') > "%AGENT_DIR%\\config.json"',
        '',
        'powershell -NoProfile -Command "$code = @\'\n' +
`const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const TABLES = ${tablesJson};

async function fetchTable(t) {
  const all = [];
  let from = 0;
  while (true) {
    const r = await fetch(cfg.supabaseUrl + '/rest/v1/' + t + '?select=*', {
      headers: {
        apikey: cfg.supabaseKey,
        Authorization: 'Bearer ' + cfg.supabaseKey,
        Range: from + '-' + (from + 999)
      }
    });
    if (!r.ok && r.status !== 206) throw new Error(t + ': HTTP ' + r.status);
    const d = await r.json();
    if (!Array.isArray(d) || d.length === 0) break;
    all.push(...d);
    if (d.length < 1000) break;
    from += 1000;
  }
  return all;
}

(async () => {
  const tabele = {};
  const statistika_tabela = {};
  let ukupno = 0;
  for (const t of TABLES) {
    const rows = await fetchTable(t.name);
    tabele[t.name] = rows;
    statistika_tabela[t.name] = rows.length;
    ukupno += rows.length;
  }
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const danasIso = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
  const datumBhs = pad(now.getDate()) + '.' + pad(now.getMonth() + 1) + '.' + now.getFullYear() + '.';
  const raw = JSON.stringify(tabele);
  const sha256 = crypto.createHash('sha256').update(raw).digest('hex');
  const snap = {
    sistem: 'Pilana-ERP',
    verzija_backupa: '2.0',
    kreirano_iso: now.toISOString(),
    datum_iso: danasIso,
    datum_bhs: datumBhs,
    vrijeme_bhs: now.toTimeString().slice(0, 8),
    izvor: 'Automatski Pozadinski Windows Agent',
    racunar: cfg.pcName,
    izvor_baza_url: cfg.supabaseUrl,
    ukupno_tabela: TABLES.length,
    ukupno_zapisa: ukupno,
    velicina_bajta: raw.length,
    sha256,
    statistika_tabela,
    tabele
  };
  const jsonOut = JSON.stringify(snap, null, 2);
  const dirs = [cfg.primaryDir, cfg.secondaryCloudDir].filter(d => d && d.trim());
  for (const dir of dirs) {
    fs.mkdirSync(path.join(dir, 'Dnevni_Backupi'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'PILANA_LIVE_BACKUP_LATEST.json'), jsonOut, 'utf8');
    const dailyPath = path.join(dir, 'Dnevni_Backupi', 'Pilana_Backup_' + danasIso + '.json');
    if (process.argv.includes('--daily') || !fs.existsSync(dailyPath)) {
      fs.writeFileSync(dailyPath, jsonOut, 'utf8');
    }
    // Rotacija starih dnevnih backupa (> keepDays)
    const cutoff = Date.now() - (cfg.keepDays || 90) * 86400000;
    for (const f of fs.readdirSync(path.join(dir, 'Dnevni_Backupi'))) {
      const fp = path.join(dir, 'Dnevni_Backupi', f);
      if (f.startsWith('Pilana_Backup_') && fs.statSync(fp).mtimeMs < cutoff) {
        try { fs.unlinkSync(fp); } catch (e) {}
      }
    }
  }
  // Javi status nazad u ERP (ui_postavke.backup_heartbeat)
  const zapis = {
    vrijeme_iso: now.toISOString(),
    datum_bhs: datumBhs + ' ' + now.toTimeString().slice(0, 5),
    racunar: cfg.pcName,
    tip: process.argv.includes('--daily') ? 'Dnevni Automatski Agent' : 'Live 15-min Cloud Agent',
    lokacija: dirs.join(' + '),
    ukupno_zapisa: ukupno,
    ukupno_tabela: TABLES.length,
    sha256: sha256.slice(0, 16)
  };
  await fetch(cfg.supabaseUrl + '/rest/v1/ui_postavke?on_conflict=modul_ime', {
    method: 'POST',
    headers: {
      apikey: cfg.supabaseKey,
      Authorization: 'Bearer ' + cfg.supabaseKey,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates'
    },
    body: JSON.stringify([{ modul_ime: 'backup_heartbeat', postavke_jsonb: { zadnji_backup: zapis, historija: [zapis] } }])
  }).catch(() => {});
  console.log('[OK] Pilana-ERP Backup uspjesan! Ukupno zapisa:', ukupno, '| Folderi:', dirs.join(', '));
})().catch(e => { console.error('[GRESKA]', e.message); process.exit(1); });
` + '\n\'@; Set-Content -Path \'%AGENT_DIR%\\worker.mjs\' -Value $code -Encoding UTF8"',
        '',
        'echo.',
        'echo Pokrecem prvi probni backup odmah...',
        'node "%AGENT_DIR%\\worker.mjs" --daily',
        '',
        'echo.',
        'echo Registrujem automatske zadatake u Windows Task Scheduleru...',
        'schtasks /Create /F /SC MINUTE /MO 15 /TN "PilanaERP_LiveCloudBackup" /TR "cmd /c node \\"%AGENT_DIR%\\worker.mjs\\"" >nul 2>nul',
        'schtasks /Create /F /SC DAILY /ST 19:00 /TN "PilanaERP_DnevniBackup" /TR "cmd /c node \\"%AGENT_DIR%\\worker.mjs\\" --daily" >nul 2>nul',
        'echo ============================================================================',
        'echo   SVE JE AKTIVIRANO!',
        'echo   - Live Backup (svakih 15 min u OneDrive / Google Drive): AKTIVAN',
        'echo   - Dnevni Arhivski Backup (svaki dan u 19:00, cuva 90 dana): AKTIVAN',
        'echo   - Lokacija: %TARGET_DIR%',
        'echo ============================================================================',
        'pause',
    ];

    preuzmiFajl(
        batLines.join('\r\n'),
        'Instaliraj_Pilana_Dnevni_i_Live_Backup.bat',
        'application/octet-stream'
    );
};
