"use client";
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { toast } from 'sonner';
import { supabase } from '../utils/supabaseClient';
import { svirajZvukNotifikacije, PUSH_PREF_KEY } from '../utils/pushConfig';
import {
    NOTIF_KATEGORIJE,
    ucitajPravilaNotifikacija,
    spasiPravilaNotifikacija,
    getEfektivnaPravilaZaKorisnika,
    ucitajPolitikuNotifikacija,
    spasiPolitikuNotifikacija,
    spojiPolitikuSaDefaultima,
    daLiJeTrenutnoTihoVrijeme,
    getKanaliKorisnika,
    posaljiNotifikaciju,
} from '../utils/notificationHelpers';
import {
    ucitajRemindersConfig,
    spasiRemindersConfig,
    izracunajStanjePodsjetnika,
    pokreniPametnaPodsjetnica,
} from '../utils/smartReminders';
import { formatBrojBHS } from '../utils/dateHelpers';

const normKey = (r) => String(r?.username || r?.ime_prezime || '').trim().toLowerCase();

export default function NotifikacijeSettingsTab({ currentUser, initialSubTab = 'koje' }) {
    const [subTab, setSubTab] = useState(initialSubTab); // 'koje' | 'kada' | 'kome' | 'kako'
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    const [radnici, setRadnici] = useState([]);
    const [katalog, setKatalog] = useState([]);
    const [notifPravila, setNotifPravila] = useState({});
    const [politika, setPolitika] = useState(() => spojiPolitikuSaDefaultima({}));
    const [remindersCfg, setRemindersCfg] = useState({
        omoguceno: true,
        provjeriDospjeleRacune: true,
        provjeriNiskeZalihe: true,
        minZalihaGlobalM3: 0,
        artikliMinM3: {},
    });
    const [pushPretplate, setPushPretplate] = useState({});

    // Eksterni kanali (Telegram & Webhook)
    const [tgToken, setTgToken] = useState('');
    const [tgChatId, setTgChatId] = useState('');
    const [webhookUrl, setWebhookUrl] = useState('');
    const [webhookStatus, setWebhookStatus] = useState(null);

    // Automatski večernji Direktorski PDF Izvještaj na E-mail
    const [pdfEmailCfg, setPdfEmailCfg] = useState({
        omoguceno: true,
        primaoci: '',
        provider: 'resend',
        resendApiKey: '',
        brevoApiKey: '',
        fromEmail: 'Pilana ERP <onboarding@resend.dev>',
        emailWebhookUrl: '',
    });
    const [sendingTestPdfEmail, setSendingTestPdfEmail] = useState(false);

    // Filteri za KOME i Katalog zaliha
    const [roleFilter, setRoleFilter] = useState('SVI');
    const [workerSearch, setWorkerSearch] = useState('');
    const [noviArtikalSifra, setNoviArtikalSifra] = useState('');
    const [noviArtikalPrag, setNoviArtikalPrag] = useState('');
    const [remindersPreview, setRemindersPreview] = useState(null);
    const [checkingReminders, setCheckingReminders] = useState(false);

    const loadAll = useCallback(async () => {
        setLoading(true);
        try {
            const [radRes, katRes, pravilaMapa, polObj, remObj, pushRes, postIzvRes, pdfMailRes] = await Promise.all([
                supabase.from('radnici').select('*').order('ime_prezime'),
                supabase.from('katalog_proizvoda').select('sifra, naziv, kategorija').order('sifra'),
                ucitajPravilaNotifikacija(true),
                ucitajPolitikuNotifikacija(true),
                ucitajRemindersConfig(),
                supabase.from('ui_postavke').select('postavke_jsonb').eq('modul_ime', PUSH_PREF_KEY).maybeSingle(),
                supabase.from('postavke_izvjestaja').select('*').eq('id', 1).maybeSingle(),
                supabase.from('ui_postavke').select('postavke_jsonb').eq('modul_ime', 'dnevni_pdf_email_izvjestaj').maybeSingle(),
            ]);

            setRadnici(radRes.data || []);
            setKatalog(katRes.data || []);
            setNotifPravila(pravilaMapa || {});
            setPolitika(polObj);
            setRemindersCfg(remObj);
            setPushPretplate((pushRes.data?.postavke_jsonb && typeof pushRes.data.postavke_jsonb === 'object') ? pushRes.data.postavke_jsonb : {});
            setWebhookUrl(postIzvRes.data?.webhook_url || '');
            if (pdfMailRes?.data?.postavke_jsonb) {
                setPdfEmailCfg((prev) => ({ ...prev, ...pdfMailRes.data.postavke_jsonb }));
            }

            if (typeof window !== 'undefined') {
                setTgToken(localStorage.getItem('erp_tg_token') || '');
                setTgChatId(localStorage.getItem('erp_tg_chat_id') || '');
            }
        } catch (e) {
            toast.error('Greška pri učitavanju postavki obavještenja.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadAll();
    }, [loadAll]);

    const spasiSve = async () => {
        setSaving(true);
        try {
            const [resPol, resMat, resRem] = await Promise.all([
                spasiPolitikuNotifikacija(politika),
                spasiPravilaNotifikacija(notifPravila),
                spasiRemindersConfig(remindersCfg),
            ]);

            if (typeof window !== 'undefined') {
                localStorage.setItem('erp_tg_token', tgToken.trim());
                localStorage.setItem('erp_tg_chat_id', tgChatId.trim());
            }

            const { data: exPost } = await supabase.from('postavke_izvjestaja').select('*').eq('id', 1).maybeSingle();
            await Promise.all([
                supabase.from('postavke_izvjestaja').upsert({
                    id: 1,
                    ...(exPost || {}),
                    webhook_url: webhookUrl.trim(),
                }),
                supabase.from('ui_postavke').upsert([{
                    modul_ime: 'dnevni_pdf_email_izvjestaj',
                    postavke_jsonb: pdfEmailCfg,
                }], { onConflict: 'modul_ime' }),
            ]);

            if (resPol.error || resMat.error || resRem.error) {
                toast.error('Greška pri čuvanju dijela postavki: ' + (resPol.error?.message || resMat.error?.message || resRem.error?.message));
            } else {
                toast.success('✅ Sve postavke obavještenja i Push poruka (Koje • Kada • Kome • Kako) su uspješno sačuvane!');
            }
        } catch (err) {
            toast.error('Greška pri čuvanju postavki: ' + (err?.message || err));
        } finally {
            setSaving(false);
        }
    };

    // --- KOJE helpers ---
    const updateDogadjaj = (catId, patch) => {
        setPolitika((prev) => ({
            ...prev,
            dogadjaji: {
                ...prev.dogadjaji,
                [catId]: { ...(prev.dogadjaji?.[catId] || {}), ...patch },
            },
        }));
    };

    const handleProvjeriPodsjetnikeSada = async (posalji = false) => {
        setCheckingReminders(true);
        try {
            await spasiRemindersConfig(remindersCfg);
            await spasiPolitikuNotifikacija(politika);
            if (posalji) {
                const res = await pokreniPametnaPodsjetnica(currentUser, { force: true });
                setRemindersPreview(res);
                toast.success(`⚡ Provjera izvršena! Dospjelih računa: ${res?.dospjeliRacuni?.length || 0}, Niskih zaliha: ${res?.niskeZalihe?.length || 0}.`);
            } else {
                const st = await izracunajStanjePodsjetnika(remindersCfg);
                setRemindersPreview(st);
                toast.info(`📊 Pregled: ${st.dospjeliRacuni.length} dospjelih računa (${formatBrojBHS(st.ukupanDospjeliDugKM, 2)} KM) i ${st.niskeZalihe.length} artikala ispod min. zalihe.`);
            }
        } catch (e) {
            toast.error('Greška pri provjeri podsjetnika.');
        } finally {
            setCheckingReminders(false);
        }
    };

    // --- KOME helpers ---
    const toggleMatrixRule = (r, catId) => {
        const uKey = normKey(r);
        if (!uKey) return;
        setNotifPravila((prev) => {
            const efektivno = getEfektivnaPravilaZaKorisnika(r, prev);
            const noviRed = { ...efektivno, ...(prev[uKey] || {}), [catId]: !efektivno[catId] };
            return { ...prev, [uKey]: noviRed };
        });
    };

    const postaviPresetKorisnika = (r, mod) => {
        const uKey = normKey(r);
        if (!uKey) return;
        const noviRed = {};
        NOTIF_KATEGORIJE.forEach((cat) => {
            if (mod === 'SVE') noviRed[cat.id] = true;
            else if (mod === 'UPRAVA') noviRed[cat.id] = ['PONUDE_RABAT', 'PONUDE_ODOBRENJE', 'DOSPJELI_RACUNI', 'BLAGAJNA_ALARM', 'REKLAMACIJE', 'HR_ODMOR', 'LICNE_PORUKE'].includes(cat.id);
            else if (mod === 'POGON') noviRed[cat.id] = ['PROIZVODNJA_LAGER', 'NISKE_ZALIHE', 'OTPREMNICE_ALARM', 'LICNE_PORUKE'].includes(cat.id);
            else if (mod === 'SAMO_LICNE') noviRed[cat.id] = cat.id === 'LICNE_PORUKE';
            else noviRed[cat.id] = false;
        });
        setNotifPravila((prev) => ({ ...prev, [uKey]: noviRed }));
    };

    const toggleKanalKorisnika = (r, kanal) => {
        const uKey = normKey(r);
        if (!uKey) return;
        setPolitika((prev) => {
            const cur = getKanaliKorisnika(r, prev);
            return {
                ...prev,
                kanaliKorisnika: {
                    ...(prev.kanaliKorisnika || {}),
                    [uKey]: { ...cur, [kanal]: !cur[kanal] },
                },
            };
        });
    };

    const posaljiTestPushKorisniku = async (targetUsername, targetDisplay, slot = null) => {
        try {
            const res = await fetch('/api/push/send', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    testOnly: true,
                    targetUser: targetUsername,
                    targetName: targetDisplay,
                    targetSlot: slot,
                }),
            }).then((r) => r.json());
            if (res?.ok && res.sent > 0) {
                toast.success(`📲 Test Push uspješno isporučen za ${targetDisplay} (${res.sent} uređaj)!`);
            } else {
                toast.warning(res?.error || 'Uređaj nije prihvatio Push poruku.');
            }
        } catch (e) {
            toast.error('Greška pri slanju test Push poruke.');
        }
    };

    const odspojiPushUredjaj = async (userKey, slot) => {
        const kopija = { ...pushPretplate };
        if (kopija[userKey]?.[slot]) {
            delete kopija[userKey][slot];
            const { error } = await supabase
                .from('ui_postavke')
                .upsert([{ modul_ime: PUSH_PREF_KEY, postavke_jsonb: kopija }], { onConflict: 'modul_ime' });
            if (!error) {
                setPushPretplate(kopija);
                toast.info(`Odspojen ${slot === 'mobile' ? 'mobitel' : 'računar'} za korisnika ${userKey}.`);
            }
        }
    };

    const handleSimulatorTest = async () => {
        const ime = currentUser?.ime_prezime || currentUser?.username || 'Superadmin';
        svirajZvukNotifikacije(false, politika.kako?.zvukStil);
        await posaljiNotifikaciju({
            korisnik: ime,
            akcija: 'TEST_PRAVILA_OBAVJESTENJA',
            detalji: `Simulacija obavještenja prema vašim pravilima (Zvuk: ${politika.kako?.zvukStil}, Pozicija: ${politika.kako?.toastPozicija}).`,
            nivo_alarma: 'ŽUTO',
            meta: {
                target_user: ime,
                target_username: currentUser?.username || '',
                modul: 'podesavanja',
            },
        });
        await posaljiTestPushKorisniku(currentUser?.username || ime, ime);
    };

    const testirajWebhook = async () => {
        const url = webhookUrl.trim();
        if (!url.startsWith('http')) return toast.warning('Unesite važeći http/https Webhook URL.');
        setWebhookStatus('testing');
        try {
            const r = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ tip: 'PILANA_WEBHOOK_TEST', vrijeme: new Date().toISOString() }),
            });
            if (r.ok) {
                setWebhookStatus(`ok:${r.status}`);
                toast.success(`✅ Webhook je aktivan (HTTP ${r.status})!`);
            } else {
                setWebhookStatus(`err:${r.status}`);
                toast.error(`❌ Webhook je vratio grešku HTTP ${r.status} (npr. 410 = obrisan scenarij na Make.com).`);
            }
        } catch (e) {
            setWebhookStatus('err:network');
            toast.error('Webhook nije dostupan: ' + (e?.message || 'mrežna greška'));
        }
    };

    const filtriraniRadnici = useMemo(() => {
        return radnici.filter((r) => {
            if (roleFilter !== 'SVI' && String(r.uloga || '').toLowerCase() !== roleFilter.toLowerCase()) return false;
            if (workerSearch.trim()) {
                const q = workerSearch.toLowerCase();
                if (!String(r.ime_prezime || '').toLowerCase().includes(q) && !String(r.username || '').toLowerCase().includes(q)) return false;
            }
            return true;
        });
    }, [radnici, roleFilter, workerSearch]);

    const brojAktivnihPushUredjaja = useMemo(() => {
        let count = 0;
        Object.values(pushPretplate || {}).forEach((entry) => {
            if (entry?.desktop?.subscription?.endpoint) count += 1;
            if (entry?.mobile?.subscription?.endpoint) count += 1;
        });
        return count;
    }, [pushPretplate]);

    const tihoStanje = daLiJeTrenutnoTihoVrijeme(politika);
    const brojAktivnihDogadjaja = Object.values(politika.dogadjaji || {}).filter((d) => d?.aktivno !== false).length;

    if (loading) {
        return (
            <div className="p-10 bg-theme-card rounded-box border border-theme-border text-center text-xs font-black uppercase text-theme-muted animate-pulse">
                Učitavam centar za obavještenja i Push pravila...
            </div>
        );
    }

    return (
        <div className="space-y-6 animate-in fade-in" data-testid="notifikacije-settings-hub">
            {/* GORNJA PREGLEDNA KONTROLNA TRAKA */}
            <div className="bg-theme-card p-5 rounded-box border-2 border-theme-accent/40 shadow-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm sm:text-base font-black uppercase tracking-wider text-theme-text">
                            🔔 Upravljanje Obavještenjima i Push Porukama
                        </h3>
                        <button
                            type="button"
                            onClick={() => setPolitika((p) => ({ ...p, globalnoOmoguceno: !p.globalnoOmoguceno }))}
                            className={`px-3 py-1 rounded-full text-[10px] font-black uppercase border transition-all ${
                                politika.globalnoOmoguceno
                                    ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                                    : 'bg-red-500/20 text-red-400 border-red-500/40'
                            }`}
                        >
                            {politika.globalnoOmoguceno ? '● Sistem Aktivan' : '○ Sistem Pauziran'}
                        </button>
                    </div>
                    <div className="flex flex-wrap gap-2 text-[10px] font-bold text-theme-muted">
                        <span className="px-2.5 py-0.5 rounded-lg bg-theme-panel border border-theme-border">
                            📋 Aktivno vrsta događaja: <b className="text-theme-text">{brojAktivnihDogadjaja}/{NOTIF_KATEGORIJE.length}</b>
                        </span>
                        <span className="px-2.5 py-0.5 rounded-lg bg-theme-panel border border-theme-border">
                            {tihoStanje.tiho ? '🌙 Trenutno je Tiho Vrijeme' : '☀️ Redovni režim isporuke'}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-lg bg-theme-panel border border-theme-border">
                            📲 Povezanih Push uređaja: <b className="text-emerald-400">{brojAktivnihPushUredjaja}</b>
                        </span>
                    </div>
                </div>

                <div className="flex flex-wrap gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={handleSimulatorTest}
                        data-testid="simulate-notif-policy-btn"
                        className="px-4 py-3 rounded-xl bg-theme-panel hover:border-theme-accent border border-theme-border text-theme-text text-[10px] font-black uppercase transition-all"
                    >
                        🧪 Isprobaj Uživo
                    </button>
                    <button
                        type="button"
                        disabled={saving}
                        onClick={spasiSve}
                        data-testid="save-all-notif-settings-btn"
                        className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase shadow-lg transition-all disabled:opacity-50"
                    >
                        {saving ? '⏳ Spašavam...' : '💾 Spasi Sve Postavke'}
                    </button>
                </div>
            </div>

            {/* 4 JASNA KORAKA: KOJE • KADA • KOME • KAKO */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                {[
                    { id: 'koje', num: '1. KOJE', title: 'Vrste Događaja & Pragovi', desc: 'Šta sistem prati, hitnost i granice', icon: '📋' },
                    { id: 'kada', num: '2. KADA', title: 'Vrijeme & Noćni Mir', desc: 'Tiho vrijeme, vikend i podsjetnici', icon: '🕒' },
                    { id: 'kome', num: '3. KOME', title: 'Korisnici & Push Uređaji', desc: 'Ko prima šta i na koje uređaje', icon: '👥' },
                    { id: 'kako', num: '4. KAKO', title: 'Izgled, Zvuk & Kanali', desc: 'Popup, tonovi, zaključani ekran', icon: '🎨' },
                ].map((item) => {
                    const active = subTab === item.id;
                    return (
                        <button
                            key={item.id}
                            type="button"
                            data-testid={`notif-subtab-${item.id}`}
                            onClick={() => setSubTab(item.id)}
                            className={`p-3.5 rounded-2xl border text-left transition-all ${
                                active
                                    ? 'bg-theme-accent text-white border-blue-400 shadow-lg scale-[1.01]'
                                    : 'bg-theme-card text-theme-text border-theme-border hover:border-theme-accent/60'
                            }`}
                        >
                            <div className="flex items-center justify-between">
                                <span className={`text-[10px] font-black uppercase tracking-widest ${active ? 'text-blue-100' : 'text-theme-accent'}`}>
                                    {item.icon} {item.num}
                                </span>
                            </div>
                            <div className="text-xs font-black uppercase mt-1 truncate">{item.title}</div>
                            <div className={`text-[10px] mt-0.5 truncate ${active ? 'text-blue-100/90' : 'text-theme-muted'}`}>{item.desc}</div>
                        </button>
                    );
                })}
            </div>

            {/* ===================================================================== */}
            {/* TAB 1: KOJE (DOGAĐAJI, NIVOI HITNOSTI, KANALI PO DOGAĐAJU I PRAGOVI) */}
            {/* ===================================================================== */}
            {subTab === 'koje' && (
                <div className="space-y-6">
                    <div className="bg-theme-card p-6 rounded-box border border-theme-border shadow-xl space-y-4">
                        <div className="border-b border-theme-border pb-3">
                            <h4 className="text-xs sm:text-sm font-black uppercase text-theme-text">
                                📋 1. Koja obavještenja sistem prati i preko kojih kanala ih šalje
                            </h4>
                            <p className="text-[11px] text-theme-muted mt-1">
                                Za svaku vrstu događaja odaberite da li je aktivna, koji joj je nivo hitnosti (<b className="text-red-400">CRVENO</b>, <b className="text-amber-400">ŽUTO</b>, <b className="text-blue-400">INFO</b>) i koje kanale pokreće (Zvonce, Popup na ekranu, Zvuk, Pozadinski Push na mobitel/laptop).
                            </p>
                        </div>

                        <div className="space-y-3">
                            {NOTIF_KATEGORIJE.map((cat) => {
                                const cfg = politika.dogadjaji?.[cat.id] || { aktivno: true, nivo: cat.defaultNivo || 'ŽUTO', zvonce: true, toast: true, zvuk: true, push: true, eksterni: false };
                                return (
                                    <div
                                        key={cat.id}
                                        className={`p-4 rounded-2xl border transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
                                            cfg.aktivno ? 'bg-theme-panel border-theme-border' : 'bg-theme-panel/40 border-theme-border/50 opacity-60'
                                        }`}
                                    >
                                        <div className="flex items-start gap-3 min-w-0 flex-1">
                                            <button
                                                type="button"
                                                onClick={() => updateDogadjaj(cat.id, { aktivno: !cfg.aktivno })}
                                                className={`mt-0.5 w-11 h-6 rounded-full p-0.5 transition-all shrink-0 ${cfg.aktivno ? 'bg-emerald-500' : 'bg-slate-700'}`}
                                                title={cfg.aktivno ? 'Uključeno — klikni za isključivanje' : 'Isključeno — klikni za uključivanje'}
                                            >
                                                <div className={`w-5 h-5 rounded-full bg-white transition-transform ${cfg.aktivno ? 'translate-x-5' : ''}`} />
                                            </button>
                                            <div className="min-w-0">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="text-sm">{cat.ikona}</span>
                                                    <span className="text-xs font-black uppercase text-theme-text">{cat.naziv}</span>
                                                    <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-theme-card border border-theme-border text-theme-muted">
                                                        {cat.grupa}
                                                    </span>
                                                </div>
                                                <p className="text-[11px] text-theme-muted mt-0.5">{cat.opis}</p>
                                            </div>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                                            {/* NIVO HITNOSTI */}
                                            <select
                                                value={cfg.nivo || 'ŽUTO'}
                                                disabled={!cfg.aktivno}
                                                onChange={(e) => updateDogadjaj(cat.id, { nivo: e.target.value })}
                                                className={`px-2.5 py-2 rounded-xl text-[10px] font-black uppercase border outline-none cursor-pointer ${
                                                    cfg.nivo === 'CRVENO'
                                                        ? 'bg-red-950/50 text-red-400 border-red-500/50'
                                                        : cfg.nivo === 'ŽUTO'
                                                            ? 'bg-amber-950/50 text-amber-400 border-amber-500/50'
                                                            : 'bg-blue-950/50 text-blue-400 border-blue-500/50'
                                                }`}
                                            >
                                                <option value="CRVENO">🚨 CRVENO (Hitno)</option>
                                                <option value="ŽUTO">⚠️ ŽUTO (Važno)</option>
                                                <option value="INFO">ℹ️ INFO (Blago)</option>
                                            </select>

                                            {/* KANALI PO DOGAĐAJU */}
                                            {[
                                                { key: 'zvonce', lbl: '🔔 Zvonce' },
                                                { key: 'toast', lbl: '💬 Popup' },
                                                { key: 'zvuk', lbl: '🔊 Zvuk' },
                                                { key: 'push', lbl: '📲 Push' },
                                            ].map((ch) => {
                                                const on = cfg[ch.key] !== false;
                                                return (
                                                    <button
                                                        key={ch.key}
                                                        type="button"
                                                        disabled={!cfg.aktivno}
                                                        onClick={() => updateDogadjaj(cat.id, { [ch.key]: !on })}
                                                        className={`px-2.5 py-2 rounded-xl text-[10px] font-black uppercase border transition-all ${
                                                            on
                                                                ? 'bg-emerald-600/20 text-emerald-400 border-emerald-500/40'
                                                                : 'bg-theme-card text-theme-muted border-theme-border line-through opacity-60'
                                                        }`}
                                                    >
                                                        {ch.lbl}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* POSLOVNI PRAGOVI ZA AUTOMATSKE ALARME (DUGOVANJA & MINIMALNE ZALIHE) */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        <div className="bg-theme-card p-6 rounded-box border border-amber-500/30 shadow-xl space-y-4">
                            <h4 className="text-xs font-black uppercase text-amber-400 border-b border-theme-border pb-2">
                                ⚖️ Pragovi Okidanja Finansijskih i Pogonskih Alarma
                            </h4>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                <div>
                                    <label className="text-[9px] font-black uppercase text-theme-muted block mb-1">Dospjeli račun — min. dana kašnjenja</label>
                                    <input
                                        type="number"
                                        min="1"
                                        value={politika.pragovi?.minDanaKasnjenjaRacuna ?? 1}
                                        onChange={(e) => setPolitika((p) => ({ ...p, pragovi: { ...p.pragovi, minDanaKasnjenjaRacuna: Math.max(1, parseInt(e.target.value, 10) || 1) } }))}
                                        className="w-full p-3 rounded-xl bg-theme-panel border border-theme-border text-xs font-black text-theme-text outline-none focus:border-amber-500"
                                    />
                                </div>
                                <div>
                                    <label className="text-[9px] font-black uppercase text-theme-muted block mb-1">Dospjeli račun — min. iznos duga (KM)</label>
                                    <input
                                        type="number"
                                        min="1"
                                        value={politika.pragovi?.minIznosDugaRacunaKM ?? 10}
                                        onChange={(e) => setPolitika((p) => ({ ...p, pragovi: { ...p.pragovi, minIznosDugaRacunaKM: Math.max(0, parseFloat(e.target.value) || 0) } }))}
                                        className="w-full p-3 rounded-xl bg-theme-panel border border-theme-border text-xs font-black text-theme-text outline-none focus:border-amber-500"
                                    />
                                </div>
                                <div>
                                    <label className="text-[9px] font-black uppercase text-theme-muted block mb-1">Globalna min. zaliha po artiklu (m³)</label>
                                    <input
                                        type="number"
                                        min="0"
                                        step="0.5"
                                        value={remindersCfg.minZalihaGlobalM3 ?? 0}
                                        onChange={(e) => setRemindersCfg((r) => ({ ...r, minZalihaGlobalM3: Math.max(0, parseFloat(e.target.value) || 0) }))}
                                        className="w-full p-3 rounded-xl bg-theme-panel border border-theme-border text-xs font-black text-theme-text outline-none focus:border-amber-500"
                                    />
                                    <span className="text-[9px] text-theme-muted">0 = prati samo artikle dodane desno</span>
                                </div>
                                <div>
                                    <label className="text-[9px] font-black uppercase text-theme-muted block mb-1">Zastoj mašine za alarm (minuta)</label>
                                    <input
                                        type="number"
                                        min="1"
                                        max="1440"
                                        value={politika.pragovi?.minZastojMasineMinuta ?? 15}
                                        onChange={(e) => setPolitika((p) => ({ ...p, pragovi: { ...p.pragovi, minZastojMasineMinuta: Math.max(1, parseInt(e.target.value, 10) || 15) } }))}
                                        className="w-full p-3 rounded-xl bg-theme-panel border border-theme-border text-xs font-black text-theme-text outline-none focus:border-amber-500"
                                    />
                                </div>
                            </div>

                            <div className="flex flex-wrap gap-2 pt-2">
                                <button
                                    type="button"
                                    disabled={checkingReminders}
                                    onClick={() => handleProvjeriPodsjetnikeSada(false)}
                                    className="flex-1 py-2.5 px-3 rounded-xl bg-theme-panel hover:border-amber-500 border border-theme-border text-[10px] font-black uppercase text-theme-text"
                                >
                                    🔍 Izračunaj trenutno stanje
                                </button>
                                <button
                                    type="button"
                                    disabled={checkingReminders}
                                    onClick={() => handleProvjeriPodsjetnikeSada(true)}
                                    className="flex-1 py-2.5 px-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-black uppercase shadow-md"
                                >
                                    ⚡ Pošalji podsjetnike odmah
                                </button>
                            </div>

                            {remindersPreview && (
                                <div className="p-3 rounded-xl bg-theme-panel border border-theme-border text-[11px] space-y-1">
                                    <div>🧾 Dospjelih računa iznad praga: <b className="text-amber-400">{remindersPreview.dospjeliRacuni?.length || 0}</b> (Ukupno: <b>{formatBrojBHS(remindersPreview.ukupanDospjeliDugKM || 0, 2)} KM</b>)</div>
                                    <div>📦 Artikala ispod minimalne zalihe: <b className="text-amber-400">{remindersPreview.niskeZalihe?.length || 0}</b></div>
                                </div>
                            )}
                        </div>

                        {/* MINIMALNE ZALIHE PO POJEDINAČNOM ARTIKLU */}
                        <div className="bg-theme-card p-6 rounded-box border border-emerald-500/30 shadow-xl space-y-4">
                            <h4 className="text-xs font-black uppercase text-emerald-400 border-b border-theme-border pb-2">
                                📦 Minimalna Zaliha (m³) po Pojedinačnom Artiklu
                            </h4>
                            <p className="text-[10px] text-theme-muted">
                                Postavite minimalnu količinu u m³ za ključne proizvode — čim lager padne ispod tog broja, sistem šalje upozorenje.
                            </p>
                            <div className="flex flex-wrap sm:flex-nowrap gap-2">
                                <select
                                    value={noviArtikalSifra}
                                    onChange={(e) => setNoviArtikalSifra(e.target.value)}
                                    className="flex-1 min-w-0 p-3 rounded-xl bg-theme-panel border border-theme-border text-xs font-bold text-theme-text outline-none"
                                >
                                    <option value="">-- Odaberi proizvod iz kataloga --</option>
                                    {katalog.map((k) => (
                                        <option key={k.sifra} value={k.sifra}>{k.sifra} — {k.naziv}</option>
                                    ))}
                                </select>
                                <input
                                    type="number"
                                    min="0.1"
                                    step="0.5"
                                    value={noviArtikalPrag}
                                    onChange={(e) => setNoviArtikalPrag(e.target.value)}
                                    placeholder="Min m³"
                                    className="w-28 p-3 rounded-xl bg-theme-panel border border-theme-border text-xs font-black text-emerald-400 outline-none text-center"
                                />
                                <button
                                    type="button"
                                    onClick={() => {
                                        const val = parseFloat(noviArtikalPrag);
                                        if (!noviArtikalSifra || !(val > 0)) return toast.warning('Odaberite artikal i unesite prag > 0 m³.');
                                        setRemindersCfg((prev) => ({
                                            ...prev,
                                            artikliMinM3: { ...(prev.artikliMinM3 || {}), [noviArtikalSifra]: val },
                                        }));
                                        setNoviArtikalSifra('');
                                        setNoviArtikalPrag('');
                                    }}
                                    className="px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase"
                                >
                                    + Dodaj
                                </button>
                            </div>

                            <div className="space-y-1.5 max-h-48 overflow-y-auto custom-scrollbar pr-1">
                                {Object.entries(remindersCfg.artikliMinM3 || {}).length === 0 ? (
                                    <p className="text-[10px] text-theme-muted italic py-4 text-center border border-dashed border-theme-border rounded-xl">
                                        Nema pojedinačnih pragova po artiklu.
                                    </p>
                                ) : (
                                    Object.entries(remindersCfg.artikliMinM3 || {}).map(([sifra, minM3]) => {
                                        const info = katalog.find((k) => k.sifra === sifra);
                                        return (
                                            <div key={sifra} className="flex items-center justify-between p-2.5 rounded-xl bg-theme-panel border border-theme-border text-xs">
                                                <span className="font-bold text-theme-text truncate pr-2">
                                                    <b>{sifra}</b> {info ? `— ${info.naziv}` : ''}
                                                </span>
                                                <div className="flex items-center gap-2 shrink-0">
                                                    <span className="text-emerald-400 font-black">min {formatBrojBHS(minM3, 2)} m³</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setRemindersCfg((prev) => {
                                                                const next = { ...(prev.artikliMinM3 || {}) };
                                                                delete next[sifra];
                                                                return { ...prev, artikliMinM3: next };
                                                            });
                                                        }}
                                                        className="px-2 py-0.5 rounded bg-red-900/30 text-red-400 hover:bg-red-600 hover:text-white text-[10px] font-black"
                                                    >
                                                        ✕
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ===================================================================== */}
            {/* TAB 2: KADA (TIHO VRIJEME, VIKEND, FREKVENCIJA I JUTARNJI PODSJETNIK) */}
            {/* ===================================================================== */}
            {subTab === 'kada' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="bg-theme-card p-6 rounded-box border border-indigo-500/40 shadow-xl space-y-5">
                        <div className="flex items-center justify-between border-b border-theme-border pb-3">
                            <div>
                                <h4 className="text-xs sm:text-sm font-black uppercase text-indigo-300">
                                    🌙 Noćni Mir / Tiho Vrijeme (Do Not Disturb)
                                </h4>
                                <p className="text-[11px] text-theme-muted mt-0.5">
                                    Utišava zvučni signal i pozadinski Push na mobitelu tokom noći, dok sva obavještenja uredno ostaju sačuvana u zvoncu za ujutro.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setPolitika((p) => ({ ...p, kada: { ...p.kada, tihoVrijemeOmoguceno: !p.kada?.tihoVrijemeOmoguceno } }))}
                                className={`w-12 h-6 rounded-full p-0.5 transition-all shrink-0 ${politika.kada?.tihoVrijemeOmoguceno ? 'bg-indigo-500' : 'bg-slate-700'}`}
                            >
                                <div className={`w-5 h-5 rounded-full bg-white transition-transform ${politika.kada?.tihoVrijemeOmoguceno ? 'translate-x-6' : ''}`} />
                            </button>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="text-[9px] font-black uppercase text-theme-muted block mb-1">Tiho vrijeme počinje (navečer)</label>
                                <input
                                    type="time"
                                    value={politika.kada?.tihoOd || '22:00'}
                                    onChange={(e) => setPolitika((p) => ({ ...p, kada: { ...p.kada, tihoOd: e.target.value } }))}
                                    className="w-full p-3.5 rounded-xl bg-theme-panel border border-theme-border text-sm font-black text-theme-text outline-none focus:border-indigo-500"
                                />
                            </div>
                            <div>
                                <label className="text-[9px] font-black uppercase text-theme-muted block mb-1">Tiho vrijeme završava (ujutro)</label>
                                <input
                                    type="time"
                                    value={politika.kada?.tihoDo || '06:30'}
                                    onChange={(e) => setPolitika((p) => ({ ...p, kada: { ...p.kada, tihoDo: e.target.value } }))}
                                    className="w-full p-3.5 rounded-xl bg-theme-panel border border-theme-border text-sm font-black text-theme-text outline-none focus:border-indigo-500"
                                />
                            </div>
                        </div>

                        <div
                            onClick={() => setPolitika((p) => ({ ...p, kada: { ...p.kada, hitnoPremoscavaTihoVrijeme: !p.kada?.hitnoPremoscavaTihoVrijeme } }))}
                            className="p-4 rounded-2xl bg-theme-panel border border-theme-border hover:border-red-500/40 cursor-pointer flex items-center justify-between gap-3"
                        >
                            <div>
                                <div className="text-xs font-black uppercase text-theme-text">🚨 Hitni alarmi (CRVENO i Odobrenja) prolaze i noću</div>
                                <div className="text-[10px] text-theme-muted mt-0.5">Ako je uključeno, kritične izmjene u blagajni ili zahtjevi za odobrenje stižu odmah bez obzira na sat.</div>
                            </div>
                            <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase ${politika.kada?.hitnoPremoscavaTihoVrijeme !== false ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-slate-300'}`}>
                                {politika.kada?.hitnoPremoscavaTihoVrijeme !== false ? 'DA' : 'NE'}
                            </span>
                        </div>

                        <div
                            onClick={() => setPolitika((p) => ({ ...p, kada: { ...p.kada, vikendSamoHitno: !p.kada?.vikendSamoHitno } }))}
                            className="p-4 rounded-2xl bg-theme-panel border border-theme-border hover:border-indigo-500/40 cursor-pointer flex items-center justify-between gap-3"
                        >
                            <div>
                                <div className="text-xs font-black uppercase text-theme-text">📅 Nedjeljom šalji Push samo za hitne (CRVENO) događaje</div>
                                <div className="text-[10px] text-theme-muted mt-0.5">Sprječava nebitne ŽUTO/INFO push poruke na mobitel nedjeljom.</div>
                            </div>
                            <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase ${politika.kada?.vikendSamoHitno ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-slate-300'}`}>
                                {politika.kada?.vikendSamoHitno ? 'DA' : 'NE'}
                            </span>
                        </div>
                    </div>

                    <div className="bg-theme-card p-6 rounded-box border border-theme-border shadow-xl space-y-5">
                        <h4 className="text-xs sm:text-sm font-black uppercase text-emerald-400 border-b border-theme-border pb-3">
                            ⏱️ Dinamika Slanja i Automatski Dnevni Podsjetnici
                        </h4>

                        <div className="space-y-3">
                            <label className="text-[10px] font-black uppercase text-theme-muted block">
                                Zaštita od dupliranja istog alarma (Anti-Spam prozor)
                            </label>
                            <div className="grid grid-cols-4 gap-2">
                                {[
                                    { v: 1, lbl: '1 min' },
                                    { v: 5, lbl: '5 min' },
                                    { v: 15, lbl: '15 min' },
                                    { v: 60, lbl: '60 min' },
                                ].map((opt) => (
                                    <button
                                        key={opt.v}
                                        type="button"
                                        onClick={() => setPolitika((p) => ({ ...p, kada: { ...p.kada, dedupProzorMinuta: opt.v } }))}
                                        className={`py-2.5 rounded-xl text-xs font-black uppercase border ${
                                            (politika.kada?.dedupProzorMinuta || 1) === opt.v
                                                ? 'bg-emerald-600 text-white border-emerald-400'
                                                : 'bg-theme-panel text-theme-muted border-theme-border'
                                        }`}
                                    >
                                        {opt.lbl}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="p-4 rounded-2xl bg-theme-panel border border-theme-border space-y-3">
                            <div className="flex items-center justify-between">
                                <div>
                                    <div className="text-xs font-black uppercase text-theme-text">🌅 Automatski dnevni pregled (Računi & Lager)</div>
                                    <div className="text-[10px] text-theme-muted">Jednom dnevno pri prvoj jutarnjoj prijavi uprave provjerava dugovanja i zalihe.</div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setRemindersCfg((r) => ({ ...r, omoguceno: !r.omoguceno }))}
                                    className={`px-3 py-1 rounded-full text-[10px] font-black uppercase ${remindersCfg.omoguceno ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-slate-300'}`}
                                >
                                    {remindersCfg.omoguceno ? 'Uključeno' : 'Isključeno'}
                                </button>
                            </div>
                            <div className="grid grid-cols-2 gap-2 pt-1">
                                <button
                                    type="button"
                                    onClick={() => setRemindersCfg((r) => ({ ...r, provjeriDospjeleRacune: !r.provjeriDospjeleRacune }))}
                                    className={`p-2.5 rounded-xl border text-[10px] font-black uppercase ${remindersCfg.provjeriDospjeleRacune ? 'bg-emerald-900/30 border-emerald-500/40 text-emerald-400' : 'bg-theme-card border-theme-border text-theme-muted'}`}
                                >
                                    {remindersCfg.provjeriDospjeleRacune ? '✓ ' : '✕ '} Dospjeli Računi
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setRemindersCfg((r) => ({ ...r, provjeriNiskeZalihe: !r.provjeriNiskeZalihe }))}
                                    className={`p-2.5 rounded-xl border text-[10px] font-black uppercase ${remindersCfg.provjeriNiskeZalihe ? 'bg-emerald-900/30 border-emerald-500/40 text-emerald-400' : 'bg-theme-card border-theme-border text-theme-muted'}`}
                                >
                                    {remindersCfg.provjeriNiskeZalihe ? '✓ ' : '✕ '} Niske Zalihe
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ===================================================================== */}
            {/* TAB 3: KOME (MATRICA PO KORISNIKU, KANALI PO KORISNIKU & UREĐAJI)     */}
            {/* ===================================================================== */}
            {subTab === 'kome' && (
                <div className="space-y-6">
                    {/* FILTER TRAKA */}
                    <div className="bg-theme-card p-4 rounded-2xl border border-theme-border flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap gap-1.5">
                            {[
                                { id: 'SVI', lbl: 'Svi korisnici' },
                                { id: 'superadmin', lbl: '👑 Superadmin' },
                                { id: 'admin', lbl: '⭐ Admin / Šef' },
                                { id: 'manager', lbl: '📊 Menadžer' },
                                { id: 'operater', lbl: '👷 Operater' },
                            ].map((f) => (
                                <button
                                    key={f.id}
                                    type="button"
                                    onClick={() => setRoleFilter(f.id)}
                                    className={`px-3 py-2 rounded-xl text-[10px] font-black uppercase border transition-all ${
                                        roleFilter === f.id
                                            ? 'bg-theme-accent text-white border-blue-400'
                                            : 'bg-theme-panel text-theme-muted border-theme-border hover:text-theme-text'
                                    }`}
                                >
                                    {f.lbl}
                                </button>
                            ))}
                        </div>
                        <input
                            type="text"
                            value={workerSearch}
                            onChange={(e) => setWorkerSearch(e.target.value)}
                            placeholder="🔍 Pronađi radnika po imenu ili username-u..."
                            className="w-full sm:w-72 p-2.5 rounded-xl bg-theme-panel border border-theme-border text-xs font-bold text-theme-text outline-none focus:border-theme-accent"
                        />
                    </div>

                    {/* A) MATRICA KOJE VRSTE DOGAĐAJA PRIMA SVAKI KORISNIK */}
                    <div data-testid="notif-matrix-section" className="bg-theme-card p-6 rounded-box border border-theme-border shadow-2xl space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-theme-border pb-3">
                            <div>
                                <h4 className="text-xs sm:text-sm font-black uppercase text-theme-text">
                                    👥 A) Ko prima koje vrste obavještenja i zahtjeva za odobrenje
                                </h4>
                                <p className="text-[11px] text-theme-muted mt-0.5">
                                    Kliknite polje da uključite (<b className="text-emerald-400">✓</b>) ili isključite (<b className="text-red-400">✕</b>) pojedinu kategoriju za svakog radnika, ili iskoristite brze profile desno.
                                </p>
                            </div>
                            <button
                                type="button"
                                data-testid="save-notif-matrix-btn"
                                disabled={saving}
                                onClick={spasiSve}
                                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black uppercase shadow-md"
                            >
                                💾 Spasi Matricu
                            </button>
                        </div>

                        <div className="overflow-x-auto custom-scrollbar">
                            <table className="w-full text-left border-collapse min-w-[920px]">
                                <thead>
                                    <tr className="border-b border-theme-border text-[9px] uppercase font-black text-theme-muted">
                                        <th className="py-3 px-3 sticky left-0 bg-theme-card z-10">Radnik / Uloga</th>
                                        {NOTIF_KATEGORIJE.map((cat) => (
                                            <th key={cat.id} className="py-3 px-1.5 text-center" title={cat.opis}>
                                                <span className="block text-sm mb-0.5">{cat.ikona}</span>
                                                <span>{cat.kratki}</span>
                                            </th>
                                        ))}
                                        <th className="py-3 px-2 text-right">Brzi profil</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-theme-border/60">
                                    {filtriraniRadnici.map((r) => {
                                        const efektivno = getEfektivnaPravilaZaKorisnika(r, notifPravila);
                                        const uKey = normKey(r);
                                        return (
                                            <tr key={r.id} data-testid={`matrix-row-${uKey}`} className="hover:bg-theme-panel/60 transition-colors">
                                                <td className="py-3 px-3 sticky left-0 bg-theme-card/95 z-10">
                                                    <div className="font-black text-xs text-theme-text uppercase">{r.ime_prezime}</div>
                                                    <div className="text-[9px] text-theme-muted font-bold">
                                                        @{r.username} • <span className="uppercase text-theme-accent">{r.uloga}</span>
                                                    </div>
                                                </td>
                                                {NOTIF_KATEGORIJE.map((cat) => {
                                                    const checked = Boolean(efektivno[cat.id]);
                                                    return (
                                                        <td key={cat.id} className="py-2 px-1.5 text-center">
                                                            <button
                                                                type="button"
                                                                data-testid={`matrix-cell-${uKey}-${cat.id}`}
                                                                aria-pressed={checked}
                                                                onClick={() => toggleMatrixRule(r, cat.id)}
                                                                title={`${r.ime_prezime} — ${cat.naziv}`}
                                                                className={`w-8 h-8 rounded-xl border-2 font-black text-xs transition-all inline-flex items-center justify-center ${
                                                                    checked
                                                                        ? 'bg-emerald-600 border-emerald-400 text-white shadow-sm'
                                                                        : 'bg-theme-panel border-theme-border text-theme-muted hover:border-red-400'
                                                                }`}
                                                            >
                                                                {checked ? '✓' : '✕'}
                                                            </button>
                                                        </td>
                                                    );
                                                })}
                                                <td className="py-2 px-2 text-right whitespace-nowrap">
                                                    <div className="inline-flex gap-1">
                                                        <button type="button" onClick={() => postaviPresetKorisnika(r, 'SVE')} className="px-2 py-1 rounded-lg bg-emerald-900/20 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-600 hover:text-white text-[8px] font-black uppercase">Sve</button>
                                                        <button type="button" onClick={() => postaviPresetKorisnika(r, 'UPRAVA')} className="px-2 py-1 rounded-lg bg-amber-900/20 text-amber-400 border border-amber-500/30 hover:bg-amber-600 hover:text-white text-[8px] font-black uppercase">Uprava</button>
                                                        <button type="button" onClick={() => postaviPresetKorisnika(r, 'POGON')} className="px-2 py-1 rounded-lg bg-purple-900/20 text-purple-400 border border-purple-500/30 hover:bg-purple-600 hover:text-white text-[8px] font-black uppercase">Pogon</button>
                                                        <button type="button" onClick={() => postaviPresetKorisnika(r, 'SAMO_LICNE')} className="px-2 py-1 rounded-lg bg-blue-900/20 text-blue-400 border border-blue-500/30 hover:bg-blue-600 hover:text-white text-[8px] font-black uppercase">Lične</button>
                                                        <button type="button" onClick={() => postaviPresetKorisnika(r, 'NISTA')} className="px-2 py-1 rounded-lg bg-red-900/20 text-red-400 border border-red-500/30 hover:bg-red-600 hover:text-white text-[8px] font-black uppercase">Ništa</button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* B) KANALI ISPORUKE I AKTIVNI PUSH UREĐAJI PO SVAKOM KORISNIKU */}
                    <div className="bg-theme-card p-6 rounded-box border border-blue-500/30 shadow-xl space-y-4">
                        <div className="border-b border-theme-border pb-3">
                            <h4 className="text-xs sm:text-sm font-black uppercase text-blue-400">
                                📲 B) Na koje uređaje i kanale stižu obavještenja za svakog korisnika (Laptop vs Mobitel)
                            </h4>
                            <p className="text-[11px] text-theme-muted mt-0.5">
                                Ovdje možete npr. operateru ostaviti samo Zvonce u aplikaciji, a sebi uključiti i Push na Laptop i Push na Mobitel — uz direktan pregled koji uređaji su trenutno registrovani i test dugme za svaki uređaj.
                            </p>
                        </div>

                        <div className="space-y-2.5">
                            {filtriraniRadnici.map((r) => {
                                const uKey = normKey(r);
                                const kanali = getKanaliKorisnika(r, politika);
                                const pushEntry = pushPretplate[uKey] || Object.values(pushPretplate).find((e) => normKey(e) === uKey) || null;
                                const deskLbl = pushEntry?.desktop?.label || null;
                                const mobLbl = pushEntry?.mobile?.label || null;

                                return (
                                    <div key={r.id} className="p-4 rounded-2xl bg-theme-panel border border-theme-border flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="text-xs font-black uppercase text-theme-text">{r.ime_prezime}</span>
                                                <span className="text-[9px] font-bold text-theme-muted">@{r.username} ({r.uloga})</span>
                                            </div>
                                            <div className="flex flex-wrap gap-2 mt-1.5 text-[9px] font-bold">
                                                <span className={`px-2 py-0.5 rounded-lg border inline-flex items-center gap-1.5 ${deskLbl ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-400' : 'bg-theme-card border-theme-border text-theme-muted'}`}>
                                                    💻 {deskLbl || 'Laptop nije vezan'}
                                                    {deskLbl && (
                                                        <>
                                                            <button type="button" onClick={() => posaljiTestPushKorisniku(r.username, r.ime_prezime, 'desktop')} className="underline hover:text-white ml-1">Test</button>
                                                            <button type="button" onClick={() => odspojiPushUredjaj(uKey, 'desktop')} className="text-red-400 hover:text-red-300">✕</button>
                                                        </>
                                                    )}
                                                </span>
                                                <span className={`px-2 py-0.5 rounded-lg border inline-flex items-center gap-1.5 ${mobLbl ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-400' : 'bg-theme-card border-theme-border text-theme-muted'}`}>
                                                    📱 {mobLbl || 'Mobitel nije vezan'}
                                                    {mobLbl && (
                                                        <>
                                                            <button type="button" onClick={() => posaljiTestPushKorisniku(r.username, r.ime_prezime, 'mobile')} className="underline hover:text-white ml-1">Test</button>
                                                            <button type="button" onClick={() => odspojiPushUredjaj(uKey, 'mobile')} className="text-red-400 hover:text-red-300">✕</button>
                                                        </>
                                                    )}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="flex flex-wrap gap-1.5 shrink-0">
                                            {[
                                                { k: 'zvonce', lbl: '🔔 Zvonce' },
                                                { k: 'toast', lbl: '💬 Popup' },
                                                { k: 'zvuk', lbl: '🔊 Zvuk' },
                                                { k: 'pushDesktop', lbl: '💻 Push Računar' },
                                                { k: 'pushMobile', lbl: '📱 Push Mobitel' },
                                            ].map((ch) => {
                                                const active = kanali[ch.k] !== false;
                                                return (
                                                    <button
                                                        key={ch.k}
                                                        type="button"
                                                        onClick={() => toggleKanalKorisnika(r, ch.k)}
                                                        className={`px-2.5 py-1.5 rounded-xl text-[9px] font-black uppercase border transition-all ${
                                                            active
                                                                ? 'bg-blue-600/20 text-blue-300 border-blue-500/40'
                                                                : 'bg-theme-card text-theme-muted border-theme-border line-through opacity-55'
                                                        }`}
                                                    >
                                                        {ch.lbl}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}

            {/* ===================================================================== */}
            {/* TAB 4: KAKO (IZGLED POPUPA, ZVUK, PUSH ZAKLJUČANI EKRAN & TELEGRAM)   */}
            {/* ===================================================================== */}
            {subTab === 'kako' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* A) IZGLED U APLIKACIJI I ZVUČNI PROFIL */}
                    <div className="bg-theme-card p-6 rounded-box border border-theme-border shadow-xl space-y-5">
                        <h4 className="text-xs sm:text-sm font-black uppercase text-theme-accent border-b border-theme-border pb-3">
                            🎨 Izgled Popup Obavještenja i Zvučni Tonovi
                        </h4>

                        <div>
                            <label className="text-[10px] font-black uppercase text-theme-muted block mb-2">Pozicija iskačućih obavještenja na ekranu</label>
                            <div className="grid grid-cols-3 gap-2">
                                {[
                                    { id: 'top-right', lbl: '↗️ Gore Desno' },
                                    { id: 'top-center', lbl: '⬆️ Gore Sredina' },
                                    { id: 'bottom-right', lbl: '↘️ Dolje Desno' },
                                ].map((pos) => (
                                    <button
                                        key={pos.id}
                                        type="button"
                                        onClick={() => setPolitika((p) => ({ ...p, kako: { ...p.kako, toastPozicija: pos.id } }))}
                                        className={`py-2.5 px-3 rounded-xl text-[10px] font-black uppercase border ${
                                            politika.kako?.toastPozicija === pos.id
                                                ? 'bg-theme-accent text-white border-blue-400'
                                                : 'bg-theme-panel text-theme-muted border-theme-border'
                                        }`}
                                    >
                                        {pos.lbl}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="text-[9px] font-black uppercase text-theme-muted block mb-1">Trajanje standardne poruke (sek)</label>
                                <input
                                    type="number"
                                    min="3"
                                    max="30"
                                    value={politika.kako?.toastTrajanjeSekundi ?? 6}
                                    onChange={(e) => setPolitika((p) => ({ ...p, kako: { ...p.kako, toastTrajanjeSekundi: Math.max(3, parseInt(e.target.value, 10) || 6) } }))}
                                    className="w-full p-3 rounded-xl bg-theme-panel border border-theme-border text-xs font-black text-theme-text"
                                />
                            </div>
                            <div>
                                <label className="text-[9px] font-black uppercase text-theme-muted block mb-1">Trajanje hitne CRVENE poruke (sek)</label>
                                <input
                                    type="number"
                                    min="5"
                                    max="60"
                                    value={politika.kako?.toastHitnoTrajanjeSekundi ?? 10}
                                    onChange={(e) => setPolitika((p) => ({ ...p, kako: { ...p.kako, toastHitnoTrajanjeSekundi: Math.max(5, parseInt(e.target.value, 10) || 10) } }))}
                                    className="w-full p-3 rounded-xl bg-theme-panel border border-theme-border text-xs font-black text-red-400"
                                />
                            </div>
                        </div>

                        <div>
                            <label className="text-[10px] font-black uppercase text-theme-muted block mb-2">Zvučni signal (klikni 🔊 za preslušavanje)</label>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {[
                                    { id: 'chime', lbl: '🎵 Prijatni Dvoton (Ured)' },
                                    { id: 'industrial', lbl: '🚨 Industrijski Alarm (Pogon)' },
                                    { id: 'soft', lbl: '🔔 Tihi Diskretni Ton' },
                                    { id: 'off', lbl: '🔇 Potpuno Bešumno' },
                                ].map((st) => (
                                    <div
                                        key={st.id}
                                        className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                                            politika.kako?.zvukStil === st.id
                                                ? 'bg-blue-600/20 border-blue-400 text-theme-text'
                                                : 'bg-theme-panel border-theme-border text-theme-muted'
                                        }`}
                                    >
                                        <button
                                            type="button"
                                            onClick={() => setPolitika((p) => ({ ...p, kako: { ...p.kako, zvukStil: st.id } }))}
                                            className="text-[10px] font-black uppercase text-left flex-1"
                                        >
                                            {st.lbl}
                                        </button>
                                        {st.id !== 'off' && (
                                            <button
                                                type="button"
                                                onClick={() => svirajZvukNotifikacije(st.id === 'industrial', st.id)}
                                                className="px-2 py-1 rounded-lg bg-theme-card border border-theme-border text-[10px] hover:border-theme-accent"
                                                title="Poslušaj zvuk"
                                            >
                                                🔊
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* B) STIL PUSH PORUKE NA MOBITELU/LAPTOPU & EKSTERNI KANALI (TELEGRAM / WEBHOOK) */}
                    <div className="space-y-6">
                        <div className="bg-theme-card p-6 rounded-box border border-emerald-500/30 shadow-xl space-y-3">
                            <h4 className="text-xs sm:text-sm font-black uppercase text-emerald-400 border-b border-theme-border pb-2">
                                📲 Ponašanje Push Poruke na Mobitelu i Laptopu
                            </h4>

                            {[
                                {
                                    key: 'zadrziHitniPushNaEkranu',
                                    title: '📌 Zadrži hitne Push poruke na ekranu dok ih ne otvorim',
                                    desc: 'Hitni alarmi i zahtjevi za odobrenje se neće sami skloniti sa ekrana mobitela ili Windowsa.',
                                },
                                {
                                    key: 'prikaziImeRadnikaUPushu',
                                    title: '👤 Prikaži ime radnika u tekstu Push poruke',
                                    desc: 'Odmah na zaključanom ekranu vidite ko je izvršio akciju ili poslao zahtjev.',
                                },
                                {
                                    key: 'sakrijIznoseNaZakljucanomEkranu',
                                    title: '🔒 Privatni mod zaključanog ekrana (sakrij KM / EUR iznose)',
                                    desc: 'Zamjenjuje novčane iznose sa "*** KM" u tekstu Push notifikacije radi diskrecije.',
                                },
                                {
                                    key: 'prikaziSazetakPriPrijavi',
                                    title: '🌅 Prikaži kratki sažetak nepročitanih alarma pri otvaranju ERP-a',
                                    desc: 'Jedna uredna obavijest ako vas čekaju nepročitani alarmi od ranije.',
                                },
                            ].map((opt) => {
                                const val = Boolean(politika.kako?.[opt.key]);
                                return (
                                    <div
                                        key={opt.key}
                                        onClick={() => setPolitika((p) => ({ ...p, kako: { ...p.kako, [opt.key]: !val } }))}
                                        className="p-3.5 rounded-xl bg-theme-panel border border-theme-border hover:border-emerald-500/40 cursor-pointer flex items-center justify-between gap-3"
                                    >
                                        <div>
                                            <div className="text-[11px] font-black uppercase text-theme-text">{opt.title}</div>
                                            <div className="text-[10px] text-theme-muted mt-0.5">{opt.desc}</div>
                                        </div>
                                        <span className={`px-2.5 py-1 rounded-full text-[9px] font-black uppercase shrink-0 ${val ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-slate-300'}`}>
                                            {val ? 'UKLJ' : 'ISKLJ'}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>

                        <div className="bg-theme-card p-6 rounded-box border border-theme-border shadow-xl space-y-3">
                            <h4 className="text-xs font-black uppercase text-amber-400 border-b border-theme-border pb-2">
                                🌐 Dodatni Eksterni Kanali (Telegram Bot & Webhook)
                            </h4>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <input
                                    type="password"
                                    value={tgToken}
                                    onChange={(e) => setTgToken(e.target.value)}
                                    placeholder="Telegram Bot Token (opciono)"
                                    className="p-2.5 rounded-xl bg-theme-panel border border-theme-border text-xs font-mono text-theme-text outline-none"
                                />
                                <input
                                    type="text"
                                    value={tgChatId}
                                    onChange={(e) => setTgChatId(e.target.value)}
                                    placeholder="Telegram Chat ID (opciono)"
                                    className="p-2.5 rounded-xl bg-theme-panel border border-theme-border text-xs font-mono text-theme-text outline-none"
                                />
                            </div>
                            <div className="flex flex-wrap gap-2">
                                <input
                                    type="text"
                                    value={webhookUrl}
                                    onChange={(e) => setWebhookUrl(e.target.value)}
                                    placeholder="Webhook URL (npr. Make.com / Slack / n8n — ostavite prazno ako se ne koristi)"
                                    className="flex-1 min-w-[200px] p-2.5 rounded-xl bg-theme-panel border border-theme-border text-xs font-mono text-amber-300 outline-none"
                                />
                                <button
                                    type="button"
                                    onClick={testirajWebhook}
                                    className="px-3 py-2.5 rounded-xl bg-theme-panel hover:border-amber-500 border border-theme-border text-[10px] font-black uppercase text-theme-text"
                                >
                                    🧪 Test
                                </button>
                                {webhookUrl && (
                                    <button
                                        type="button"
                                        onClick={() => { setWebhookUrl(''); setWebhookStatus(null); toast.info('Webhook polje očišćeno — kliknite Spasi Sve Postavke.'); }}
                                        className="px-3 py-2.5 rounded-xl bg-red-900/25 border border-red-500/30 text-red-400 hover:bg-red-600 hover:text-white text-[10px] font-black uppercase"
                                    >
                                        🧹 Očisti
                                    </button>
                                )}
                            </div>
                            {webhookStatus && webhookStatus.startsWith('err:') && (
                                <p className="text-[10px] text-red-400 font-bold">
                                    ⚠️ Ovaj Webhook URL trenutno ne radi ({webhookStatus}). Preporučujemo da kliknete &quot;Očisti&quot; i spasite postavke ako ga više ne koristite.
                                </p>
                            )}
                        </div>

                        {/* C) AUTOMATSKI VEČERNJI DIREKTORSKI PDF IZVJEŠTAJ NA E-MAIL (1 STRANA A4) */}
                        <div data-testid="daily-pdf-email-settings-card" className="bg-theme-card p-6 rounded-box border-2 border-sky-500/40 shadow-xl space-y-3.5">
                            <div className="flex items-center justify-between gap-2 border-b border-theme-border pb-2.5">
                                <div>
                                    <h4 className="text-xs sm:text-sm font-black uppercase text-sky-400">
                                        📧 Večernji Direktorski PDF Izvještaj na E-mail (19:00h)
                                    </h4>
                                    <p className="text-[10px] text-theme-muted mt-0.5">
                                        Svako veče automatski generiše kompletan presjek dana na 1 A4 PDF stranici i šalje ga na mail.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setPdfEmailCfg((p) => ({ ...p, omoguceno: !p.omoguceno }))}
                                    className={`px-3 py-1.5 rounded-full text-[10px] font-black uppercase shrink-0 ${
                                        pdfEmailCfg.omoguceno ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-slate-300'
                                    }`}
                                >
                                    {pdfEmailCfg.omoguceno ? 'UKLJUČENO' : 'ISKLJUČENO'}
                                </button>
                            </div>

                            <div>
                                <label className="text-[9px] font-black uppercase text-theme-muted block mb-1">
                                    E-mail adrese primalaca (odvojene zarezom)
                                </label>
                                <input
                                    type="text"
                                    value={pdfEmailCfg.primaoci || ''}
                                    onChange={(e) => setPdfEmailCfg((p) => ({ ...p, primaoci: e.target.value }))}
                                    placeholder="npr. edin@ttmdoo.com, uprava@ttmdoo.com"
                                    className="w-full p-2.5 rounded-xl bg-theme-panel border border-theme-border text-xs font-bold text-theme-text outline-none focus:border-sky-500"
                                />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <div>
                                    <label className="text-[9px] font-black uppercase text-theme-muted block mb-1">Servis za slanje e-maila</label>
                                    <select
                                        value={pdfEmailCfg.provider || 'resend'}
                                        onChange={(e) => setPdfEmailCfg((p) => ({ ...p, provider: e.target.value }))}
                                        className="w-full p-2.5 rounded-xl bg-theme-panel border border-theme-border text-xs font-black text-theme-text outline-none"
                                    >
                                        <option value="resend">Resend API (Preporučeno — besplatno)</option>
                                        <option value="brevo">Brevo (Sendinblue) API</option>
                                        <option value="webhook">Email Webhook (Make / Gmail Relay)</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="text-[9px] font-black uppercase text-theme-muted block mb-1">Pošiljalac (From adresa)</label>
                                    <input
                                        type="text"
                                        value={pdfEmailCfg.fromEmail || ''}
                                        onChange={(e) => setPdfEmailCfg((p) => ({ ...p, fromEmail: e.target.value }))}
                                        placeholder="Pilana ERP <izvjestaji@ttmdoo.com>"
                                        className="w-full p-2.5 rounded-xl bg-theme-panel border border-theme-border text-xs font-mono text-theme-text outline-none"
                                    />
                                </div>
                            </div>

                            {pdfEmailCfg.provider === 'brevo' ? (
                                <input
                                    type="password"
                                    value={pdfEmailCfg.brevoApiKey || ''}
                                    onChange={(e) => setPdfEmailCfg((p) => ({ ...p, brevoApiKey: e.target.value }))}
                                    placeholder="Brevo API Key (xkeysib-...)"
                                    className="w-full p-2.5 rounded-xl bg-theme-panel border border-theme-border text-xs font-mono text-theme-text outline-none"
                                />
                            ) : pdfEmailCfg.provider === 'webhook' ? (
                                <input
                                    type="text"
                                    value={pdfEmailCfg.emailWebhookUrl || ''}
                                    onChange={(e) => setPdfEmailCfg((p) => ({ ...p, emailWebhookUrl: e.target.value }))}
                                    placeholder="https://hook.eu1.make.com/... ili Google Apps Script URL"
                                    className="w-full p-2.5 rounded-xl bg-theme-panel border border-theme-border text-xs font-mono text-theme-text outline-none"
                                />
                            ) : (
                                <input
                                    type="password"
                                    value={pdfEmailCfg.resendApiKey || ''}
                                    onChange={(e) => setPdfEmailCfg((p) => ({ ...p, resendApiKey: e.target.value }))}
                                    placeholder="Resend API Key (re_... sa resend.com — besplatno 3.000 mailova/mj)"
                                    className="w-full p-2.5 rounded-xl bg-theme-panel border border-theme-border text-xs font-mono text-theme-text outline-none"
                                />
                            )}

                            <div className="flex flex-wrap gap-2 pt-1">
                                <a
                                    href="/api/reports/daily-pdf-email?download=1"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="flex-1 py-2.5 px-3 rounded-xl bg-theme-panel hover:border-sky-400 border border-theme-border text-sky-300 text-[10px] font-black uppercase text-center transition-all"
                                >
                                    📄 Preuzmi Današnji PDF (1 str.)
                                </a>
                                <button
                                    type="button"
                                    disabled={sendingTestPdfEmail}
                                    onClick={async () => {
                                        setSendingTestPdfEmail(true);
                                        try {
                                            const res = await fetch('/api/reports/daily-pdf-email', {
                                                method: 'POST',
                                                headers: { 'Content-Type': 'application/json' },
                                                body: JSON.stringify({ overrideCfg: pdfEmailCfg }),
                                            }).then((r) => r.json());
                                            if (res?.ok) {
                                                toast.success(`📧 Direktorski PDF izvještaj poslan na: ${(res.sentTo || []).join(', ')}!`);
                                            } else {
                                                toast.warning(res?.error || 'Provjerite e-mail primaoca i API ključ.');
                                            }
                                        } catch (e) {
                                            toast.error('Greška pri slanju PDF izvještaja.');
                                        } finally {
                                            setSendingTestPdfEmail(false);
                                        }
                                    }}
                                    className="flex-1 py-2.5 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-[10px] font-black uppercase shadow-lg transition-all"
                                >
                                    {sendingTestPdfEmail ? '⏳ Šaljem PDF...' : '📧 Pošalji PDF na Mail Odmah'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
