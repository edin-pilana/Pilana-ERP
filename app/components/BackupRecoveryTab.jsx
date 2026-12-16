"use client";
import React, { useState, useEffect, useCallback } from 'react';
import { toast } from 'sonner';
import { supabase, getActiveDatabaseInfo, aktivirajRezervnuBazu, vratiNaGlavnuBazu } from '../utils/supabaseClient';
import { formatBrojBHS, prikazDatumaBHS, toLocalIso } from '../utils/dateHelpers';
import {
    ERP_BACKUP_TABLES,
    BACKUP_HEARTBEAT_KEY,
    daLiPreglednikPodrzavaLiveFolder,
    poveziLiveBackupFolder,
    provjeriStatusPovezanogFoldera,
    zatraziDozvoluZaPovezaniFolder,
    obrisiFolderHandleLokalno,
    izvrsiSyncUPovezaniFolder,
    kreirajKompletanBackupSnapshot,
    generisiKompletanSqlRestore,
    generisiOfflineEmergencyHtml,
    preuzmiFajl,
    vratiBazuIzBackupa,
    preuzmiWindowsAutomatskiBackupAgent,
    evidentirajBackupHeartbeat,
} from '../utils/backupHelpers';

export default function BackupRecoveryTab({ prikaziDialog, zatvoriDialog, currentUser }) {
    const isSuperadmin = currentUser?.uloga === 'superadmin';
    const [dbInfo, setDbInfo] = useState(() => getActiveDatabaseInfo());
    const [heartbeat, setHeartbeat] = useState(null);
    const [folderStatus, setFolderStatus] = useState({ connected: false, permission: 'none', folderName: null, cloudType: null });
    const [pcName, setPcName] = useState(() => (typeof window !== 'undefined' ? (localStorage.getItem('pilana_backup_pc_name') || 'Edin-Glavni-PC') : 'Edin-Glavni-PC'));
    const [autoLiveSync, setAutoLiveSync] = useState(() => (typeof window !== 'undefined' ? localStorage.getItem('pilana_auto_live_backup') !== 'off' : true));

    const [busy, setBusy] = useState(false);
    const [progress, setProgress] = useState(null);

    // State za učitani backup fajl za oporavak (Restore)
    const [loadedSnapshot, setLoadedSnapshot] = useState(null);
    const [loadedFileName, setLoadedFileName] = useState('');
    const [restoreMode, setRestoreMode] = useState('ALL'); // 'ALL' | 'CUSTOM'
    const [selectedTables, setSelectedTables] = useState(() => ERP_BACKUP_TABLES.map((t) => t.name));

    // State za prelazak na rezervnu (Failover) Supabase bazu
    const [failoverUrl, setFailoverUrl] = useState(() => (typeof window !== 'undefined' ? (localStorage.getItem('pilana_failover_supabase_url') || '') : ''));
    const [failoverKey, setFailoverKey] = useState(() => (typeof window !== 'undefined' ? (localStorage.getItem('pilana_failover_supabase_key') || '') : ''));

    const ucitajStatus = useCallback(async () => {
        setDbInfo(getActiveDatabaseInfo());
        const fSt = await provjeriStatusPovezanogFoldera();
        setFolderStatus(fSt);
        try {
            const { data } = await supabase
                .from('ui_postavke')
                .select('postavke_jsonb')
                .eq('modul_ime', BACKUP_HEARTBEAT_KEY)
                .maybeSingle();
            if (data?.postavke_jsonb) setHeartbeat(data.postavke_jsonb);
        } catch (e) {}
    }, []);

    useEffect(() => {
        ucitajStatus();
    }, [ucitajStatus]);

    if (!isSuperadmin) {
        return (
            <div className="bg-theme-card p-8 rounded-box border border-red-500/40 text-center space-y-2">
                <h3 className="text-red-400 font-black uppercase text-sm">🔒 Samo za Superadmina</h3>
                <p className="text-xs text-theme-muted">Pristup sigurnosnim kopijama kompletne baze i oporavku sistema dozvoljen je isključivo vlasniku / superadminu.</p>
            </div>
        );
    }

    const sacuvajImeKompjutera = (val) => {
        setPcName(val);
        try { localStorage.setItem('pilana_backup_pc_name', val); } catch (e) {}
    };

    const toggleAutoLiveSync = () => {
        const next = !autoLiveSync;
        setAutoLiveSync(next);
        try { localStorage.setItem('pilana_auto_live_backup', next ? 'on' : 'off'); } catch (e) {}
        toast.info(next ? '⚡ Automatski Live Sync u povezani folder je uključen.' : 'Automatski Live Sync u pregledniku je pauziran.');
    };

    const handlePoveziFolder = async () => {
        if (!daLiPreglednikPodrzavaLiveFolder()) {
            return toast.warning('Direktno povezivanje foldera radi u Chrome ili Microsoft Edge pregledniku na računaru. Za ostale uređaje koristite dugme za preuzimanje ili Windows Agent ispod.');
        }
        const res = await poveziLiveBackupFolder();
        if (res.ok) {
            toast.success(`📁 Povezan folder "${res.folderName}" (${res.cloudType})! Pokrećem prvi Live + Dnevni backup...`);
            await ucitajStatus();
            await handlePokreniFolderSync(true);
        } else if (res.reason !== 'cancelled') {
            toast.error('Greška pri odabiru foldera: ' + res.reason);
        }
    };

    const handleObnoviDozvolu = async () => {
        const res = await zatraziDozvoluZaPovezaniFolder();
        await ucitajStatus();
        if (res.ok) {
            toast.success(`✅ Dozvola potvrđena za folder "${res.folderName}". Pokrećem sinhronizaciju...`);
            await handlePokreniFolderSync(false);
        } else {
            toast.warning('Dozvola za pisanje u folder nije odobrena.');
        }
    };

    const handleOdspojiFolder = async () => {
        await obrisiFolderHandleLokalno();
        await ucitajStatus();
        toast.info('Povezani backup folder na ovom kompjuteru je odspojen.');
    };

    const handlePokreniFolderSync = async (forceDaily = true) => {
        setBusy(true);
        setProgress({ korak: 0, ukupno: ERP_BACKUP_TABLES.length, tabela: 'Priprema...', procenat: 2 });
        try {
            const res = await izvrsiSyncUPovezaniFolder({
                requestPermissionIfNeeded: true,
                forceDailyArchive: forceDaily,
                racunarNaziv: pcName,
                onProgress: (p) => setProgress(p),
            });
            if (res.ok) {
                toast.success(`✅ Live + Dnevni Backup snimljen u "${res.folderName}" (${formatBrojBHS(res.snapshot.ukupno_zapisa, 0)} zapisa u 33 tabele)!`);
                await ucitajStatus();
            } else if (res.reason === 'not_connected') {
                toast.warning('Prvo kliknite "Odaberi Backup Folder" (npr. vaš OneDrive ili Google Drive folder).');
            } else if (res.reason === 'permission_needed') {
                toast.warning(`Potvrdite dozvolu pristupa za folder "${res.folderName}".`);
            } else {
                toast.error('Greška pri sinhronizaciji: ' + (res.reason || 'nepoznato'));
            }
        } catch (err) {
            toast.error('Greška pri snimanju u folder: ' + (err?.message || err));
        } finally {
            setBusy(false);
            setProgress(null);
        }
    };

    const handleRucnoPreuzimanje = async (format = 'JSON') => {
        setBusy(true);
        setProgress({ korak: 0, ukupno: ERP_BACKUP_TABLES.length, tabela: 'Čitam sve 33 tabele...', procenat: 3 });
        try {
            const snap = await kreirajKompletanBackupSnapshot({
                izvor: `Ručni eksport (${format})`,
                racunarNaziv: pcName,
                onProgress: (p) => setProgress(p),
            });
            const danas = toLocalIso(new Date());
            if (format === 'JSON') {
                preuzmiFajl(JSON.stringify(snap, null, 2), `Pilana_ERP_Kompletan_Backup_${danas}.json`, 'application/json;charset=utf-8');
            } else if (format === 'SQL') {
                const sql = generisiKompletanSqlRestore(snap);
                preuzmiFajl(sql, `Pilana_ERP_Kompletna_Baza_${danas}.sql`, 'application/sql;charset=utf-8');
            } else if (format === 'HTML') {
                const html = generisiOfflineEmergencyHtml(snap);
                preuzmiFajl(html, `Pilana_ERP_Hitni_Offline_Pregled_${danas}.html`, 'text/html;charset=utf-8');
            }
            await evidentirajBackupHeartbeat({
                racunar: pcName,
                tip: `Ručno preuzimanje (${format})`,
                lokacija: 'Preuzeto na uređaj',
                ukupno_zapisa: snap.ukupno_zapisa,
                ukupno_tabela: snap.ukupno_tabela,
                sha256: snap.sha256,
            });
            await ucitajStatus();
            toast.success(`✅ Preuzet ${format} backup (${formatBrojBHS(snap.ukupno_zapisa, 0)} zapisa iz svih 33 tabela)!`);
        } catch (err) {
            toast.error('Greška pri kreiranju backupa: ' + (err?.message || err));
        } finally {
            setBusy(false);
            setProgress(null);
        }
    };

    const handleUcitajBackupFajl = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const txt = await file.text();
            const parsed = JSON.parse(txt);
            if (!parsed?.tabele || typeof parsed.tabele !== 'object') {
                return toast.error('Odabrani fajl nije važeći Pilana-ERP JSON backup!');
            }
            setLoadedSnapshot(parsed);
            setLoadedFileName(file.name);
            toast.success(`📂 Učitan backup "${file.name}" (${formatBrojBHS(parsed.ukupno_zapisa || 0, 0)} zapisa, datum: ${parsed.datum_bhs || parsed.datum_iso || 'N/A'}).`);
        } catch (err) {
            toast.error('Neispravan JSON fajl: ' + (err?.message || err));
        }
    };

    const pokreniRestore = (uRezervnuBazu = false) => {
        if (!loadedSnapshot) return toast.warning('Prvo odaberite .json backup fajl sa računara / OneDrive-a / Google Drive-a!');
        if (uRezervnuBazu && (!failoverUrl.trim().startsWith('https://') || failoverKey.trim().length < 30)) {
            return toast.warning('Unesite ispravan URL (https://...) i Anon Key rezervne Supabase baze!');
        }
        const tabeleZaPovrat = restoreMode === 'ALL' ? null : selectedTables;
        if (restoreMode === 'CUSTOM' && selectedTables.length === 0) {
            return toast.warning('Označite barem jednu tabelu za vraćanje!');
        }

        prikaziDialog({
            tip: 'upozorenje',
            naslov: uRezervnuBazu ? '🚨 Punjenje Rezervne Baze i Prelazak na Nju' : '🔄 Vraćanje Podataka iz Backupa',
            poruka: uRezervnuBazu
                ? `Sistem će upisati ${loadedSnapshot.ukupno_zapisa || 0} zapisa iz fajla "${loadedFileName}" u REZERVNU bazu (${failoverUrl.trim()}) i prebaciti ovaj uređaj na rad sa tom bazom. Želite li nastaviti?`
                : `Sistem će ažurirati / vratiti podatke iz fajla "${loadedFileName}" (datum: ${loadedSnapshot.datum_bhs || ''}) u aktivnu bazu bez brisanja novijih nepovezanih zapisa (sigurni Upsert). Želite li nastaviti?`,
            confirmText: uRezervnuBazu ? '🚀 NAPUNI I PREĐI NA REZERVNU BAZU' : '🔄 VRATI PODATKE SADA',
            onConfirm: async () => {
                zatvoriDialog();
                setBusy(true);
                setProgress({ korak: 0, ukupno: ERP_BACKUP_TABLES.length, tabela: 'Vraćam podatke...', procenat: 3 });
                try {
                    const res = await vratiBazuIzBackupa(loadedSnapshot, {
                        odabraneTabele: tabeleZaPovrat,
                        targetUrl: uRezervnuBazu ? failoverUrl.trim() : '',
                        targetAnonKey: uRezervnuBazu ? failoverKey.trim() : '',
                        onProgress: (p) => setProgress(p),
                    });
                    if (uRezervnuBazu) {
                        aktivirajRezervnuBazu(failoverUrl.trim(), failoverKey.trim());
                        toast.success(`✅ Rezervna baza je napunjena (${res.vracenoZapisa} zapisa)! Prebacujem ERP na rezervnu bazu...`);
                        setTimeout(() => window.location.reload(), 1400);
                        return;
                    }
                    if (res.ok) {
                        toast.success(`✅ Uspješno vraćeno ${formatBrojBHS(res.vracenoZapisa, 0)} zapisa kroz ${res.brojTabela} tabela!`);
                    } else {
                        toast.warning(`Vraćeno ${res.vracenoZapisa} zapisa uz ${res.greske.length} upozorenja: ${res.greske[0]}`);
                    }
                } catch (err) {
                    toast.error('Greška pri vraćanju baze: ' + (err?.message || err));
                } finally {
                    setBusy(false);
                    setProgress(null);
                }
            },
            onCancel: zatvoriDialog,
        });
    };

    const handleSamoPrebaciFailover = () => {
        if (!failoverUrl.trim().startsWith('https://') || failoverKey.trim().length < 30) {
            return toast.warning('Unesite važeći Supabase URL (https://...) i Anon Key rezervne baze.');
        }
        prikaziDialog({
            tip: 'upozorenje',
            naslov: '🟠 Prelazak na Rezervnu Bazu (Failover)',
            poruka: `Aplikacija na ovom uređaju će se odmah povezati na rezervnu bazu: ${failoverUrl.trim()}. U svakom trenutku se jednim klikom možete vratiti na glavnu bazu.`,
            confirmText: '🟠 PREĐI NA REZERVNU BAZU',
            onConfirm: () => {
                zatvoriDialog();
                aktivirajRezervnuBazu(failoverUrl.trim(), failoverKey.trim());
                window.location.reload();
            },
            onCancel: zatvoriDialog,
        });
    };

    const handleVratiGlavnuBazu = () => {
        vratiNaGlavnuBazu();
        toast.success('🟢 Vraćam povezivanje na glavnu Supabase bazu...');
        setTimeout(() => window.location.reload(), 700);
    };

    const zadnji = heartbeat?.zadnji_backup || null;

    return (
        <div className="space-y-6" data-testid="backup-recovery-tab">
            {/* PROGRES TRAKA DOK TRAJE BACKUP ILI RESTORE */}
            {busy && progress && (
                <div className="p-4 rounded-2xl bg-blue-950/50 border-2 border-blue-500/60 shadow-2xl space-y-2 animate-pulse">
                    <div className="flex justify-between items-center text-xs font-black uppercase">
                        <span className="text-blue-300">⏳ Obrada ({progress.korak}/{progress.ukupno}): {progress.tabela}</span>
                        <span className="text-white">{progress.procenat}%</span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-900 rounded-full overflow-hidden">
                        <div className="h-full bg-blue-500 transition-all duration-200" style={{ width: `${progress.procenat}%` }} />
                    </div>
                </div>
            )}

            {/* 1. STATUS ZADNJEG BACKUPA & AKTIVNE BAZE */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className={`p-5 rounded-box border shadow-xl ${dbInfo.isFailover ? 'bg-amber-950/30 border-amber-500' : 'bg-theme-card border-emerald-500/40'}`}>
                    <span className="text-[10px] font-black uppercase tracking-widest text-theme-muted block">1. Aktivna Baza Podataka</span>
                    <div className="mt-2 flex items-center justify-between gap-2">
                        <span className={`text-sm font-black uppercase ${dbInfo.isFailover ? 'text-amber-400' : 'text-emerald-400'}`}>
                            {dbInfo.isFailover ? '🟠 Rezervna (Failover) Baza' : '🟢 Glavna Produkcijska Baza'}
                        </span>
                    </div>
                    <p className="text-[10px] font-mono text-theme-muted mt-1.5 truncate" title={dbInfo.url}>{dbInfo.url}</p>
                    {dbInfo.isFailover && (
                        <button
                            type="button"
                            onClick={handleVratiGlavnuBazu}
                            className="mt-3 w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black uppercase"
                        >
                            🟢 Vrati se na Glavnu Bazu
                        </button>
                    )}
                </div>

                <div className="p-5 rounded-box bg-theme-card border border-theme-border shadow-xl">
                    <span className="text-[10px] font-black uppercase tracking-widest text-theme-muted block">2. Zadnji Evidentirani Backup</span>
                    {zadnji ? (
                        <>
                            <p className="text-sm font-black text-theme-text mt-2">
                                ✅ {zadnji.datum_bhs} • {formatBrojBHS(zadnji.ukupno_zapisa || 0, 0)} zapisa
                            </p>
                            <p className="text-[10px] text-emerald-400 font-bold mt-1 truncate">
                                💻 {zadnji.racunar} • {zadnji.lokacija}
                            </p>
                            <p className="text-[9px] text-theme-muted font-mono mt-0.5">
                                {zadnji.tip} • 33 tabele • SHA: {zadnji.sha256}
                            </p>
                        </>
                    ) : (
                        <p className="text-xs text-amber-400 font-bold mt-2">
                            Još nije pokrenut prvi lokalni / cloud backup. Povežite folder ispod ili preuzmite paket!
                        </p>
                    )}
                </div>

                <div className="p-5 rounded-box bg-theme-card border border-theme-border shadow-xl">
                    <span className="text-[10px] font-black uppercase tracking-widest text-theme-muted block">3. Ovaj Kompjuter (Live Sync Folder)</span>
                    <p className={`text-sm font-black mt-2 ${folderStatus.connected && folderStatus.permission === 'granted' ? 'text-emerald-400' : folderStatus.connected ? 'text-amber-400' : 'text-theme-muted'}`}>
                        {folderStatus.connected
                            ? `📁 ${folderStatus.folderName} (${folderStatus.cloudType})`
                            : '○ Folder nije povezan na ovom uređaju'}
                    </p>
                    <p className="text-[10px] text-theme-muted mt-1">
                        {folderStatus.connected
                            ? (folderStatus.permission === 'granted'
                                ? 'Dozvola aktivna — automatski piše Live + Dnevni backup.'
                                : 'Potreban 1 klik na "Potvrdi pristup" nakon restarta preglednika.')
                            : 'Odaberite OneDrive, Google Drive ili lokalni folder na kompjuteru koji izaberete.'}
                    </p>
                </div>
            </div>

            {/* 2. DNEVNI BACKUP NA ODABRANI KOMPJUTER + LIVE CLOUD (ONEDRIVE / GOOGLE DRIVE) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-theme-card p-6 rounded-box border border-blue-500/40 shadow-2xl space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-theme-border pb-3">
                        <div>
                            <h3 className="text-blue-400 font-black uppercase text-xs tracking-wider">
                                ☁️ Live Backup u Google Drive / OneDrive + Dnevni Arhiv na Odabranom Kompjuteru
                            </h3>
                            <p className="text-[10px] text-theme-muted mt-1">
                                Odaberite folder unutar vašeg <b>OneDrive</b> ili <b>Google Drive</b> diska na kompjuteru koji izaberete — sistem u njega automatski snima i <b>Live kopiju</b> i <b>Dnevnu arhivu po datumima</b> + <b>Hitni Offline ERP</b>!
                            </p>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label className="text-[9px] font-black uppercase text-theme-muted block mb-1">Naziv ovog kompjutera u evidenciji</label>
                            <input
                                type="text"
                                value={pcName}
                                onChange={(e) => sacuvajImeKompjutera(e.target.value)}
                                placeholder="npr. Edin-Laptop ili Pilana-Ured-PC"
                                className="w-full p-3 rounded-xl bg-theme-panel border border-theme-border text-xs font-black text-theme-text outline-none focus:border-blue-500"
                            />
                        </div>
                        <div className="flex flex-col justify-end">
                            <button
                                type="button"
                                onClick={toggleAutoLiveSync}
                                className={`w-full p-3 rounded-xl border text-[10px] font-black uppercase transition-all ${autoLiveSync ? 'bg-emerald-900/30 border-emerald-500/50 text-emerald-400' : 'bg-theme-panel border-theme-border text-theme-muted'}`}
                            >
                                {autoLiveSync ? '⚡ Auto Live Sync (svakih 10 min): UKLJUČEN' : '⏸️ Auto Live Sync: PAUZIRAN'}
                            </button>
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-2.5 pt-1">
                        <button
                            type="button"
                            disabled={busy}
                            onClick={handlePoveziFolder}
                            data-testid="connect-live-backup-folder-btn"
                            className="flex-1 min-w-[210px] py-3.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-black uppercase shadow-lg transition-all disabled:opacity-50"
                        >
                            📁 {folderStatus.connected ? 'Promijeni Backup Folder' : 'Odaberi Folder (OneDrive / Google Drive / Disk)'}
                        </button>

                        {folderStatus.connected && folderStatus.permission !== 'granted' && (
                            <button
                                type="button"
                                disabled={busy}
                                onClick={handleObnoviDozvolu}
                                className="py-3.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-black uppercase shadow-lg"
                            >
                                🔓 Potvrdi Pristup Folderu
                            </button>
                        )}

                        {folderStatus.connected && (
                            <>
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handlePokreniFolderSync(true)}
                                    data-testid="sync-now-folder-btn"
                                    className="py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black uppercase shadow-lg disabled:opacity-50"
                                >
                                    🔄 Snimi Live + Dnevni Odmah
                                </button>
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={handleOdspojiFolder}
                                    className="py-3.5 px-3 rounded-xl bg-red-900/20 border border-red-500/30 text-red-400 hover:bg-red-600 hover:text-white text-[10px] font-black uppercase"
                                >
                                    ✕ Odspoji
                                </button>
                            </>
                        )}
                    </div>

                    {/* POZADINSKI WINDOWS AGENT ZA ODABRANI KOMPJUTER (RADI I KAD JE CHROME ZATVOREN!) */}
                    <div className="p-4 rounded-2xl bg-indigo-950/30 border border-indigo-500/40 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                            <div>
                                <h4 className="text-[11px] font-black uppercase text-indigo-300">
                                    💻 Pozadinski 24/7 Agent za Odabrani Kompjuter (radi i kad je ERP zatvoren!)
                                </h4>
                                <p className="text-[10px] text-theme-muted mt-0.5 leading-relaxed">
                                    Preuzmite ovaj instalater na <b>onaj kompjuter koji odaberete za backup</b> i pokrenite ga dvoklikom. Automatski će podesiti Windows Task Scheduler da <b>svakih 15 minuta</b> osvježava Live Backup u vašem OneDrive / Google Drive folderu i <b>svaki dan u 19:00</b> čuva dnevnu arhivu (čuva zadnjih 90 dana), čak i kad niko nije otvorio preglednik!
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            data-testid="download-windows-backup-agent-btn"
                            onClick={() => {
                                preuzmiWindowsAutomatskiBackupAgent(pcName);
                                toast.success('💻 Preuzet instalater! Pokrenite ga dvoklikom na kompjuteru koji ste odabrali za backup.');
                            }}
                            className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-black uppercase tracking-wider shadow-md transition-all"
                        >
                            ⬇️ Preuzmi Windows 24/7 Backup Agent (.BAT za odabrani kompjuter)
                        </button>
                    </div>
                </div>

                {/* 3. RUČNI 1-KLIK EKSPORT U 3 FORMATA */}
                <div className="lg:col-span-5 bg-theme-card p-6 rounded-box border border-theme-border shadow-xl space-y-3.5">
                    <h3 className="text-emerald-400 font-black uppercase text-xs tracking-wider border-b border-theme-border pb-3">
                        💾 Trenutno Preuzimanje Kompletne Baze (1 Klik)
                    </h3>
                    <p className="text-[10px] text-theme-muted leading-relaxed">
                        U bilo kojem trenutku preuzmite sva 3 formata sigurnosne kopije (svih 33 tabela, bez ograničenja broja redova):
                    </p>

                    <button
                        type="button"
                        disabled={busy}
                        data-testid="download-json-backup-btn"
                        onClick={() => handleRucnoPreuzimanje('JSON')}
                        className="w-full p-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-left flex items-center justify-between shadow-md transition-all disabled:opacity-50"
                    >
                        <div>
                            <span className="text-[11px] font-black uppercase block">📦 1. Kompletan JSON Backup (33 tabele)</span>
                            <span className="text-[9px] text-emerald-100">Za 1-klik povrat podataka direktno u ERP ispod</span>
                        </div>
                        <span className="text-xs font-black">⬇️ JSON</span>
                    </button>

                    <button
                        type="button"
                        disabled={busy}
                        data-testid="download-sql-backup-btn"
                        onClick={() => handleRucnoPreuzimanje('SQL')}
                        className="w-full p-3.5 rounded-xl bg-theme-panel hover:border-blue-500 border border-theme-border text-left flex items-center justify-between transition-all disabled:opacity-50"
                    >
                        <div>
                            <span className="text-[11px] font-black uppercase text-theme-text block">🗄️ 2. PostgreSQL (.SQL) Shema + Podaci</span>
                            <span className="text-[9px] text-theme-muted">Kreira sve tabele i podatke na potpuno novoj bazi</span>
                        </div>
                        <span className="text-xs font-black text-blue-400">⬇️ SQL</span>
                    </button>

                    <button
                        type="button"
                        disabled={busy}
                        data-testid="download-offline-html-btn"
                        onClick={() => handleRucnoPreuzimanje('HTML')}
                        className="w-full p-3.5 rounded-xl bg-theme-panel hover:border-amber-500 border border-theme-border text-left flex items-center justify-between transition-all disabled:opacity-50"
                    >
                        <div>
                            <span className="text-[11px] font-black uppercase text-theme-text block">🖥️ 3. Hitni Offline ERP (.HTML)</span>
                            <span className="text-[9px] text-theme-muted">Otvara račune, kupce, lager i naloge čak i bez interneta!</span>
                        </div>
                        <span className="text-xs font-black text-amber-400">⬇️ HTML</span>
                    </button>
                </div>
            </div>

            {/* 4. DISASTER RECOVERY: POVRAT PODATAKA & PRELAZAK NA REZERVNU BAZU ("DA SA TOM BAZOM MOGU NASTAVITI") */}
            <div className="bg-theme-card p-6 rounded-box border-2 border-amber-500/40 shadow-2xl space-y-5">
                <div className="border-b border-theme-border pb-3">
                    <h3 className="text-amber-400 font-black uppercase text-xs sm:text-sm tracking-wider">
                        🚨 Centar za Oporavak i Nastavak Rada u Slučaju Većeg Problema (Restore & Rezervna Cloud Baza)
                    </h3>
                    <p className="text-[10px] text-theme-muted mt-1">
                        Ako ikada dođe do brisanja podataka ili prekida glavnog clouda: učitajte <code>PILANA_LIVE_BACKUP_LATEST.json</code> sa vašeg Google Drive-a / OneDrive-a — možete vratiti podatke u postojeću bazu ili jednim klikom prebaciti cijeli ERP na novu rezervnu Supabase bazu i odmah nastaviti rad!
                    </p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    {/* LIJEVO: UČITAVANJE BACKUP FAJLA I RESTORE */}
                    <div className="lg:col-span-6 space-y-3.5">
                        <label className="text-[10px] font-black uppercase text-theme-muted block">
                            Korak A — Učitaj Backup fajl (.JSON sa OneDrive / Google Drive / Diska)
                        </label>
                        <input
                            type="file"
                            accept=".json,application/json"
                            onChange={handleUcitajBackupFajl}
                            className="w-full text-xs text-slate-400 file:mr-4 file:py-2.5 file:px-4 file:rounded-xl file:border-0 file:text-[10px] file:font-black file:uppercase file:bg-amber-600 file:text-white hover:file:bg-amber-500 cursor-pointer bg-theme-panel p-2 rounded-xl border border-theme-border"
                        />

                        {loadedSnapshot && (
                            <div className="p-3.5 rounded-2xl bg-theme-panel border border-emerald-500/40 space-y-2.5">
                                <div className="flex flex-wrap justify-between items-center gap-2 text-xs font-black">
                                    <span className="text-emerald-400">📂 {loadedFileName}</span>
                                    <span className="text-theme-text">{formatBrojBHS(loadedSnapshot.ukupno_zapisa || 0, 0)} zapisa • {loadedSnapshot.datum_bhs || ''}</span>
                                </div>
                                <div className="flex gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setRestoreMode('ALL')}
                                        className={`flex-1 py-1.5 rounded-lg text-[9px] font-black uppercase border ${restoreMode === 'ALL' ? 'bg-amber-600 text-white border-amber-400' : 'bg-theme-card text-theme-muted border-theme-border'}`}
                                    >
                                        Sve 33 tabele
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setRestoreMode('CUSTOM')}
                                        className={`flex-1 py-1.5 rounded-lg text-[9px] font-black uppercase border ${restoreMode === 'CUSTOM' ? 'bg-amber-600 text-white border-amber-400' : 'bg-theme-card text-theme-muted border-theme-border'}`}
                                    >
                                        Odaberi pojedine tabele ({selectedTables.length})
                                    </button>
                                </div>

                                {restoreMode === 'CUSTOM' && (
                                    <div className="max-h-36 overflow-y-auto grid grid-cols-2 gap-1.5 p-2 bg-theme-card rounded-xl border border-theme-border custom-scrollbar">
                                        {ERP_BACKUP_TABLES.map((t) => {
                                            const cnt = loadedSnapshot.statistika_tabela?.[t.name] ?? (loadedSnapshot.tabele?.[t.name]?.length || 0);
                                            const checked = selectedTables.includes(t.name);
                                            return (
                                                <label key={t.name} className="flex items-center gap-1.5 text-[9px] font-bold text-theme-text cursor-pointer truncate">
                                                    <input
                                                        type="checkbox"
                                                        checked={checked}
                                                        onChange={() =>
                                                            setSelectedTables((prev) =>
                                                                checked ? prev.filter((x) => x !== t.name) : [...prev, t.name]
                                                            )
                                                        }
                                                    />
                                                    <span className="truncate">{t.label} ({cnt})</span>
                                                </label>
                                            );
                                        })}
                                    </div>
                                )}

                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => pokreniRestore(false)}
                                    className="w-full py-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-black uppercase shadow-lg disabled:opacity-50"
                                >
                                    🔄 Vrati Odabrane Podatke u Aktivnu Bazu
                                </button>
                            </div>
                        )}
                    </div>

                    {/* DESNO: REZERVNA (FAILOVER) SUPABASE BAZA */}
                    <div className="lg:col-span-6 space-y-3 p-4 rounded-2xl bg-theme-panel border border-theme-border">
                        <span className="text-[10px] font-black uppercase text-amber-400 block">
                            Korak B — Hitni Prelazak na Rezervnu Cloud Bazu (Failover)
                        </span>
                        <p className="text-[10px] text-theme-muted leading-relaxed">
                            Ako glavna Supabase baza ikada postane nedostupna: otvorite rezervni Supabase projekat, u SQL Editoru pokrenite vaš <code>.SQL</code> backup fajl, a ovdje unesite URL i Anon Key te rezervne baze da odmah nastavite rad:
                        </p>
                        <input
                            type="text"
                            value={failoverUrl}
                            onChange={(e) => setFailoverUrl(e.target.value)}
                            placeholder="Rezervni Supabase URL (https://xxxxx.supabase.co)"
                            className="w-full p-2.5 rounded-xl bg-theme-card border border-theme-border text-xs font-mono text-theme-text outline-none focus:border-amber-500"
                        />
                        <input
                            type="password"
                            value={failoverKey}
                            onChange={(e) => setFailoverKey(e.target.value)}
                            placeholder="Rezervni Supabase Anon Public Key (eyJ...)"
                            className="w-full p-2.5 rounded-xl bg-theme-card border border-theme-border text-xs font-mono text-theme-text outline-none focus:border-amber-500"
                        />
                        <div className="flex flex-wrap gap-2 pt-1">
                            <button
                                type="button"
                                disabled={busy}
                                onClick={handleSamoPrebaciFailover}
                                className="flex-1 py-2.5 px-3 rounded-xl bg-amber-600/25 hover:bg-amber-600 border border-amber-500/50 text-amber-300 hover:text-white text-[10px] font-black uppercase transition-all"
                            >
                                🟠 Pređi na Rezervnu Bazu
                            </button>
                            {loadedSnapshot && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => pokreniRestore(true)}
                                    className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black uppercase shadow-md transition-all"
                                >
                                    🚀 Napuni iz Backupa & Nastavi Rad
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
