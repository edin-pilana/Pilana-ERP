"use client";
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { supabase, formatDbError } from '../utils/supabaseClient';
import PametniDialog from '../components/PametniDialog';
import {
    NOTIF_KATEGORIJE,
    ucitajPravilaNotifikacija,
    spasiPravilaNotifikacija,
    getEfektivnaPravilaZaKorisnika,
} from '../utils/notificationHelpers';
import { DOZVOLA_KREDITNI_LIMIT } from '../utils/kupacKreditHelpers';
import { DOZVOLA_POTVRDA_PONUDE, DOZVOLA_POTVRDA_OTPREMNICE } from '../utils/digitalnaPotvrdaHelpers';
import BackupRecoveryTab from '../components/BackupRecoveryTab';
import NotifikacijeSettingsTab from '../components/NotifikacijeSettingsTab';
import { toast } from 'sonner';

function SettingsSearchable({ label, value, onChange, list = [], placeholder="..." }) {
    const [open, setOpen] = useState(false);
    const wrapperRef = useRef(null);

    useEffect(() => {
        function handleClickOutside(event) { 
            if (wrapperRef.current && !wrapperRef.current.contains(event.target)) setOpen(false); 
        }
        document.addEventListener("mousedown", handleClickOutside);
        document.addEventListener("touchstart", handleClickOutside);
        return () => { 
            document.removeEventListener("mousedown", handleClickOutside); 
            document.removeEventListener("touchstart", handleClickOutside); 
        };
    }, []);

    return (
        <div ref={wrapperRef} className="relative font-black w-full min-w-0">
            {label && <label className="text-[8px] text-slate-500 uppercase ml-3 block mb-1">{label}</label>}
            <input 
                type="text" 
                data-ds="dropdown-field"
                value={value} 
                onFocus={() => setOpen(true)} 
                onChange={e => { onChange(e.target.value.toUpperCase()); setOpen(true); }} 
                className="w-full min-w-0 p-3 bg-theme-panel border border-theme-border rounded-xl text-xs text-theme-text outline-none focus:border-blue-500 uppercase relative z-10" 
                placeholder={placeholder} 
            />
            {open && list.length > 0 && (
                <div data-ds="dropdown-menu" className="absolute z-[5000] w-full mt-1 bg-theme-card border border-theme-border rounded-xl shadow-2xl max-h-40 overflow-y-auto custom-scrollbar">
                    {list.filter(i => i.toUpperCase().includes((value||'').toUpperCase())).map((item, idx) => (
                        <div key={idx} data-ds="dropdown-item" onClick={() => { onChange(item); setOpen(false); }} className="p-3 text-[10px] border-b border-theme-border hover:bg-theme-accent uppercase cursor-pointer text-theme-text hover:text-white transition-colors">
                            {item}
                        </div>
                    ))}
                    <div onClick={() => setOpen(false)} className="p-3 text-center text-[9px] text-red-500 font-black uppercase cursor-pointer hover:bg-red-500 hover:text-white transition-colors">
                        ✕ Zatvori
                    </div>
                </div>
            )}
        </div>
    );
}

function KatalogSearchableDetail({ katalog, value, onChange }) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState(value);
    const wrapperRef = useRef(null);
    useEffect(() => { setSearch(value); }, [value]);
    useEffect(() => {
        function handleClickOutside(event) {
            if (wrapperRef.current && !wrapperRef.current.contains(event.target)) setOpen(false);
        }
        document.addEventListener("mousedown", handleClickOutside);
        document.addEventListener("touchstart", handleClickOutside);
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
            document.removeEventListener("touchstart", handleClickOutside);
        };
    }, []);
    const filtered = katalog.filter(k => k.sifra.toUpperCase().includes((search||'').toUpperCase()) || k.naziv.toUpperCase().includes((search||'').toUpperCase()));

    return (
        <div ref={wrapperRef} className="relative font-black w-full min-w-0">
            <input data-ds="dropdown-field" value={search} onFocus={() => setOpen(true)} onChange={e => { setSearch(e.target.value.toUpperCase()); setOpen(true); }} placeholder="Pronađi šifru ili naziv..." className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text border border-theme-border outline-none focus:border-amber-500" />
            {open && filtered.length > 0 && (
                <div data-ds="dropdown-menu" className="absolute z-50 w-full mt-1 bg-theme-panel border border-theme-border rounded-xl shadow-2xl max-h-60 overflow-y-auto">
                    {filtered.map(k => (
                        <div key={k.sifra} data-ds="dropdown-item" onClick={() => { onChange(k.sifra); setSearch(k.sifra); setOpen(false); }} className="p-3 border-b border-theme-border hover:bg-amber-600 cursor-pointer transition-all">
                            <div className="text-theme-text text-xs font-black">{k.sifra} <span className="text-amber-300 ml-1">{k.naziv}</span></div>
                            <div className="text-[9px] text-slate-400 mt-1 uppercase">Kat: {k.kategorija} | Dim: {k.visina}x{k.sirina}x{k.duzina} cm | Cijena: <b className="text-theme-text">{k.cijena} KM</b></div>
                        </div>
                    ))}
                    <div onClick={() => setOpen(false)} className="p-2 text-center text-[8px] text-slate-500 cursor-pointer hover:text-theme-text">Zatvori</div>
                </div>
            )}
        </div>
    );
}

// ==========================================
// TABS
// ==========================================

function TabSumarije({ prikaziDialog, zatvoriDialog }) {
    const loggedUser = JSON.parse(typeof window !== 'undefined' ? localStorage.getItem('smart_timber_user') || '{}' : '{}');
    const [sumarije, setSumarije] = useState([]);
    const [podruznice, setPodruznice] = useState([]);
    const [formSum, setFormSum] = useState({ id: null, naziv: '' });
    const [isEditingSum, setIsEditingSum] = useState(false);
    
    const [formPodr, setFormPodr] = useState({ id: null, sumarija_naziv: '', naziv: '', cijena_prevoza_po_m3: '' });
    const [isEditingPodr, setIsEditingPodr] = useState(false);

    const [vrste, setVrste] = useState([]);
    const [klase, setKlase] = useState([]);
    const [novaVrsta, setNovaVrsta] = useState('');
    const [novaKlasa, setNovaKlasa] = useState('');
    
    const [cjenovnik, setCjenovnik] = useState([]);
    const [formCjenovnik, setFormCjenovnik] = useState({ sumarija_id: '', vrsta_id: '', klasa_id: '', cijena_po_m3: '' });

    useEffect(() => { load(); }, []);
    
    const load = async () => {
        try {
            const [resS, resP, resV, resK, resC] = await Promise.all([
                supabase.from('sumarije').select('*').order('naziv'),
                supabase.from('podruznice').select('*').order('naziv'),
                supabase.from('vrste_drveta').select('*').order('naziv'),
                supabase.from('klase_trupaca').select('*').order('naziv'),
                supabase.from('cjenovnik_trupaca').select(`id, cijena_po_m3, sumarija_id, vrsta_id, klasa_id, sumarije(naziv), vrste_drveta(naziv), klase_trupaca(naziv)`)
            ]);
            
            setSumarije(resS.data || []);
            setPodruznice(resP.data || []);
            setVrste(resV.data || []);
            setKlase(resK.data || []);
            setCjenovnik(resC.data || []);
        } catch (e) {
            console.error("Greška pri učitavanju baze:", e);
        }
    };

    const zapisiU_Log = async (akcija, detalji) => { await supabase.from('sistem_audit_log').insert([{ korisnik: loggedUser.ime_prezime || 'Nepoznat', akcija, detalji }]); };

    const pokreniIzmjenuSum = (item) => { setFormSum({ id: item.id, naziv: item.naziv }); setIsEditingSum(true); };
    const ponistiIzmjenuSum = () => { setFormSum({ id: null, naziv: '' }); setIsEditingSum(false); };
    const saveSumarija = async () => {
        if(!formSum.naziv.trim()) return toast.warning("Unesite naziv šumarije!");
        if(isEditingSum) {
            const { error } = await supabase.from('sumarije').update({ naziv: formSum.naziv.trim().toUpperCase() }).eq('id', formSum.id);
            if(error) return toast.error(formatDbError(error, 'Šumarija'));
            toast.success("Šumarija uspješno ažurirana!");
        } else {
            const { error } = await supabase.from('sumarije').insert([{ naziv: formSum.naziv.trim().toUpperCase() }]);
            if(error) return toast.error(formatDbError(error, 'Šumarija'));
            toast.success("Nova šumarija uspješno dodana!");
        }
        ponistiIzmjenuSum(); load();
    };
    const obrisiSumariju = (id, naziv) => { 
        prikaziDialog({
            tip: 'upozorenje',
            naslov: 'Brisanje Šumarije',
            poruka: `Da li ste sigurni da želite obrisati šumariju: ${naziv}?`,
            confirmText: '🗑️ OBRIŠI',
            cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                const { error } = await supabase.from('sumarije').delete().eq('id', id);
                zatvoriDialog();
                if (error) return toast.error(formatDbError(error, 'Brisanje šumarije'));
                if (isEditingSum && formSum.id === id) ponistiIzmjenuSum();
                toast.info(`Šumarija ${naziv} obrisana.`);
                load();
            },
            onCancel: zatvoriDialog
        });
    };

    const pokreniIzmjenuPodr = (item) => { setFormPodr({ id: item.id, sumarija_naziv: item.sumarija_naziv, naziv: item.naziv, cijena_prevoza_po_m3: item.cijena_prevoza_po_m3 || '' }); setIsEditingPodr(true); };
    const ponistiIzmjenuPodr = () => { setFormPodr({ id: null, sumarija_naziv: '', naziv: '', cijena_prevoza_po_m3: '' }); setIsEditingPodr(false); };
    const savePodruznica = async () => {
        if(!formPodr.sumarija_naziv || !formPodr.naziv.trim()) return toast.warning("Odaberite šumariju i unesite naziv podružnice!");
        const cijenaPrevoza = formPodr.cijena_prevoza_po_m3 === '' || formPodr.cijena_prevoza_po_m3 === null ? 0 : parseFloat(formPodr.cijena_prevoza_po_m3);
        if (!Number.isFinite(cijenaPrevoza) || cijenaPrevoza < 0) {
            return toast.error("Cijena prevoza po m³ ne može biti negativna!");
        }
        const payload = { sumarija_naziv: formPodr.sumarija_naziv, naziv: formPodr.naziv.trim().toUpperCase(), cijena_prevoza_po_m3: cijenaPrevoza };
        if(isEditingPodr) { 
            const { error } = await supabase.from('podruznice').update(payload).eq('id', formPodr.id); 
            if (error) return toast.error(formatDbError(error, 'Podružnica'));
            toast.success("Podružnica uspješno ažurirana!");
        } else { 
            const { error } = await supabase.from('podruznice').insert([payload]); 
            if (error) return toast.error(formatDbError(error, 'Podružnica'));
            toast.success("Nova podružnica uspješno dodana!");
        }
        ponistiIzmjenuPodr(); load();
    };
    const obrisiPodruznicu = (id, naziv) => { 
        prikaziDialog({
            tip: 'upozorenje',
            naslov: 'Brisanje Podružnice',
            poruka: `Da li ste sigurni da želite obrisati podružnicu: ${naziv}?`,
            confirmText: '🗑️ OBRIŠI',
            cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                const { error } = await supabase.from('podruznice').delete().eq('id', id);
                zatvoriDialog();
                if (error) return toast.error(formatDbError(error, 'Brisanje podružnice'));
                if (isEditingPodr && formPodr.id === id) ponistiIzmjenuPodr();
                toast.info(`Podružnica ${naziv} obrisana.`);
                load();
            },
            onCancel: zatvoriDialog
        });
    };

    const dodajVrstu = async () => { 
        if(!novaVrsta.trim()) return;
        const { error } = await supabase.from('vrste_drveta').insert([{ naziv: novaVrsta.trim().toUpperCase() }]); 
        if(error) return toast.error("❌ Greška pri snimanju vrste: " + error.message);
        toast.success("Vrsta drveta dodana!");
        setNovaVrsta(''); 
        load(); 
    };
    const obrisiVrstu = (id) => { 
        prikaziDialog({
            tip: 'upozorenje',
            naslov: 'Brisanje Vrste Drveta',
            poruka: 'Da li ste sigurni da želite obrisati ovu vrstu drveta?',
            confirmText: '🗑️ OBRIŠI',
            cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                const { error } = await supabase.from('vrste_drveta').delete().eq('id', id); 
                zatvoriDialog();
                if(error) return toast.error("Greška: " + error.message);
                toast.info("Vrsta drveta obrisana.");
                load();
            },
            onCancel: zatvoriDialog
        });
    };

    const dodajKlasu = async () => { 
        if(!novaKlasa.trim()) return;
        const { error } = await supabase.from('klase_trupaca').insert([{ naziv: novaKlasa.trim().toUpperCase() }]); 
        if(error) return toast.error("❌ Greška pri snimanju klase: " + error.message);
        toast.success("Klasa trupaca dodana!");
        setNovaKlasa(''); 
        load(); 
    };
    const obrisiKlasu = (id) => { 
        prikaziDialog({
            tip: 'upozorenje',
            naslov: 'Brisanje Klase Trupaca',
            poruka: 'Da li ste sigurni da želite obrisati ovu klasu trupaca?',
            confirmText: '🗑️ OBRIŠI',
            cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                const { error } = await supabase.from('klase_trupaca').delete().eq('id', id); 
                zatvoriDialog();
                if(error) return toast.error("Greška: " + error.message);
                toast.info("Klasa trupaca obrisana.");
                load();
            },
            onCancel: zatvoriDialog
        });
    };

    const snimiCjenovnik = async () => {
        if(!formCjenovnik.sumarija_id || !formCjenovnik.vrsta_id || !formCjenovnik.klasa_id || !formCjenovnik.cijena_po_m3) return toast.warning("Popunite sva polja za cjenovnik!");
        const cijenaNum = parseFloat(formCjenovnik.cijena_po_m3);
        if (!Number.isFinite(cijenaNum) || cijenaNum <= 0) {
            return toast.error("Cijena u cjenovniku mora biti veća od 0 KM/m³!");
        }
        const payload = { sumarija_id: formCjenovnik.sumarija_id, vrsta_id: formCjenovnik.vrsta_id, klasa_id: formCjenovnik.klasa_id, cijena_po_m3: cijenaNum };
        const { error } = await supabase.from('cjenovnik_trupaca').upsert(payload, { onConflict: 'sumarija_id, vrsta_id, klasa_id' });
        if(error) toast.error(formatDbError(error, 'Cjenovnik trupaca')); 
        else { toast.success("✅ Cijena u cjenovniku je uspješno snimljena!"); setFormCjenovnik({...formCjenovnik, cijena_po_m3: ''}); load(); }
    };
    const obrisiCjenovnik = (id) => { 
        prikaziDialog({
            tip: 'upozorenje',
            naslov: 'Brisanje Cijene',
            poruka: 'Da li ste sigurni da želite obrisati ovu stavku iz cjenovnika trupaca?',
            confirmText: '🗑️ OBRIŠI',
            cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                const { error } = await supabase.from('cjenovnik_trupaca').delete().eq('id', id);
                zatvoriDialog();
                if (error) return toast.error(formatDbError(error, 'Brisanje stavke cjenovnika'));
                toast.info("Stavka cjenovnika obrisana.");
                load();
            },
            onCancel: zatvoriDialog
        });
    };

    return (
        <div className="space-y-6 animate-in fade-in">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                
                <div className="space-y-6">
                    <div className={`bg-theme-card p-6 rounded-box border shadow-2xl transition-all ${isEditingSum ? 'border-amber-500/50' : 'border-theme-border'}`}>
                        <div className="flex justify-between items-center mb-4">
                            <h3 className={`${isEditingSum ? 'text-amber-500' : 'text-emerald-500'} font-black uppercase text-xs`}>{isEditingSum ? '✏️ Ažuriraj Šumariju' : '🌲 Nova Šumarija'}</h3>
                            {isEditingSum && <button onClick={ponistiIzmjenuSum} className="text-xs text-red-500 font-black bg-red-900/20 px-3 py-1 rounded-xl">✕</button>}
                        </div>
                        <input value={formSum.naziv} onChange={e=>setFormSum({...formSum, naziv: e.target.value})} className="w-full min-w-0 p-4 mb-4 bg-theme-panel border border-theme-border rounded-xl text-sm uppercase font-black outline-none" placeholder="Naziv šumarije..." />
                        <button onClick={saveSumarija} className={`w-full py-4 text-white font-black rounded-xl text-xs uppercase ${isEditingSum ? 'bg-amber-600' : 'bg-emerald-600'}`}>{isEditingSum ? 'Ažuriraj' : 'Snimi'}</button>
                    </div>
                    <div className="bg-theme-card p-6 rounded-box border border-theme-border shadow-xl">
                        <h3 className="text-slate-400 font-black uppercase text-[10px] mb-3">Lista Šumarija</h3>
                        <div className="space-y-2 max-h-[300px] overflow-y-auto custom-scrollbar pr-2">
                            {sumarije.length === 0 && <p className="text-[10px] text-slate-500 italic p-2">Nema unesenih šumarija.</p>}
                            {sumarije.map(s => (
                                <div key={s.id} onClick={() => pokreniIzmjenuSum(s)} className="flex justify-between items-center p-3 bg-theme-panel border border-theme-border rounded-xl cursor-pointer hover:border-emerald-500/50">
                                    <p className="text-theme-text text-xs font-black">{s.naziv}</p>
                                    <button onClick={(e)=>{e.stopPropagation(); obrisiSumariju(s.id, s.naziv);}} className="text-red-500 font-black px-3 py-1 bg-red-900/20 rounded-xl">✕</button>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>

                <div className="space-y-6">
                    <div className={`bg-theme-card p-6 rounded-box border shadow-2xl transition-all ${isEditingPodr ? 'border-amber-500/50' : 'border-theme-border'}`}>
                        <div className="flex justify-between items-center mb-4">
                            <h3 className={`${isEditingPodr ? 'text-amber-500' : 'text-emerald-400'} font-black uppercase text-xs`}>{isEditingPodr ? '✏️ Ažuriraj Podružnicu' : '🍃 Nova Podružnica'}</h3>
                            {isEditingPodr && <button onClick={ponistiIzmjenuPodr} className="text-xs text-red-500 font-black bg-red-900/20 px-3 py-1 rounded-xl">✕</button>}
                        </div>
                        <div className="space-y-3 mb-4">
                            <select value={formPodr.sumarija_naziv} onChange={e=>setFormPodr({...formPodr, sumarija_naziv: e.target.value})} className="w-full min-w-0 p-4 bg-theme-panel border border-theme-border rounded-xl text-xs uppercase font-black outline-none cursor-pointer">
                                <option value="">-- Odaberi Šumariju --</option>{sumarije.map(s=><option key={s.id} value={s.naziv}>{s.naziv}</option>)}
                            </select>
                            <input value={formPodr.naziv} onChange={e=>setFormPodr({...formPodr, naziv: e.target.value})} className="w-full min-w-0 p-4 bg-theme-panel border border-theme-border rounded-xl text-xs uppercase font-black outline-none" placeholder="Naziv Podružnice..." />
                            <div>
                                <label className="text-[8px] text-amber-500 font-black uppercase ml-2 block mb-1">Cijena Prevoza (KM/m³) iz ove podružnice</label>
                                <input type="number" value={formPodr.cijena_prevoza_po_m3} onChange={e=>setFormPodr({...formPodr, cijena_prevoza_po_m3: e.target.value})} className="w-full min-w-0 p-3 bg-amber-900/10 border border-amber-500/30 text-amber-400 font-black rounded-xl outline-none" placeholder="0.00" />
                            </div>
                        </div>
                        <button onClick={savePodruznica} className={`w-full py-4 text-white font-black rounded-xl text-xs uppercase ${isEditingPodr ? 'bg-amber-600' : 'bg-emerald-600'}`}>{isEditingPodr ? 'Ažuriraj' : 'Snimi'}</button>
                    </div>
                    <div className="bg-theme-card p-6 rounded-box border border-theme-border shadow-xl">
                        <h3 className="text-slate-400 font-black uppercase text-[10px] mb-3">Lista Podružnica</h3>
                        <div className="space-y-2 max-h-[300px] overflow-y-auto custom-scrollbar pr-2">
                            {podruznice.length === 0 && <p className="text-[10px] text-slate-500 italic p-2">Nema unesenih podružnica.</p>}
                            {podruznice.map(p => (
                                <div key={p.id} onClick={() => pokreniIzmjenuPodr(p)} className="flex justify-between items-center p-3 bg-theme-panel border border-theme-border rounded-xl cursor-pointer hover:border-emerald-500/50">
                                    <div><p className="font-black text-theme-text text-xs">{p.naziv}</p><p className="text-[9px] text-emerald-500 uppercase mt-1">Šumarija: {p.sumarija_naziv} | Prevoz: <span className="text-amber-400">{p.cijena_prevoza_po_m3||0} KM/m³</span></p></div>
                                    <button onClick={(e)=>{e.stopPropagation(); obrisiPodruznicu(p.id, p.naziv);}} className="text-red-500 font-black px-3 py-1 bg-red-900/20 rounded-xl">✕</button>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-6 border-t border-theme-border pt-6">
                <div className="lg:col-span-4 space-y-6">
                    <div className="bg-theme-card p-6 rounded-box border border-theme-border shadow-xl">
                        <h3 className="text-blue-400 font-black uppercase text-xs mb-4">🌳 Vrste Drveta</h3>
                        <div className="flex gap-2 mb-4 w-full min-w-0">
                            <input value={novaVrsta} onChange={e=>setNovaVrsta(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')dodajVrstu()}} placeholder="Nova vrsta..." className="flex-1 min-w-0 p-3 bg-theme-panel border border-theme-border rounded-xl text-xs uppercase font-black outline-none" />
                            <button onClick={dodajVrstu} className="shrink-0 bg-blue-600 px-4 rounded-xl font-black text-white hover:bg-blue-500">+</button>
                        </div>
                        <div className="flex flex-col gap-2 max-h-40 overflow-y-auto custom-scrollbar pr-1">
                            {vrste.length === 0 && <p className="text-[10px] text-slate-500 italic p-2">Nema unesenih vrsta drveta.</p>}
                            {vrste.map(v => (
                                <div key={v.id} className="flex justify-between items-center bg-theme-panel border border-theme-border p-2 rounded-lg shadow-sm">
                                    <span className="text-xs font-black uppercase ml-2 text-theme-text">{v.naziv}</span>
                                    <button onClick={()=>obrisiVrstu(v.id)} className="px-3 py-1.5 bg-red-900/30 text-red-500 font-black rounded hover:bg-red-500 hover:text-white transition-colors">✕</button>
                                </div>
                            ))}
                        </div>
                    </div>
                    <div className="bg-theme-card p-6 rounded-box border border-theme-border shadow-xl">
                        <h3 className="text-purple-400 font-black uppercase text-xs mb-4">📏 Klase Trupaca</h3>
                        <div className="flex gap-2 mb-4 w-full min-w-0">
                            <input value={novaKlasa} onChange={e=>setNovaKlasa(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')dodajKlasu()}} placeholder="Nova klasa..." className="flex-1 min-w-0 p-3 bg-theme-panel border border-theme-border rounded-xl text-xs uppercase font-black outline-none" />
                            <button onClick={dodajKlasu} className="shrink-0 bg-purple-600 px-4 rounded-xl font-black text-white hover:bg-purple-500">+</button>
                        </div>
                        <div className="flex flex-col gap-2 max-h-40 overflow-y-auto custom-scrollbar pr-1">
                            {klase.length === 0 && <p className="text-[10px] text-slate-500 italic p-2">Nema unesenih klasa.</p>}
                            {klase.map(k => (
                                <div key={k.id} className="flex justify-between items-center bg-theme-panel border border-theme-border p-2 rounded-lg shadow-sm">
                                    <span className="text-xs font-black uppercase ml-2 text-theme-text">{k.naziv}</span>
                                    <button onClick={()=>obrisiKlasu(k.id)} className="px-3 py-1.5 bg-red-900/30 text-red-500 font-black rounded hover:bg-red-500 hover:text-white transition-colors">✕</button>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>

                <div className="lg:col-span-8 bg-theme-card p-6 rounded-box border border-emerald-500/30 shadow-2xl">
                    <h3 className="text-emerald-500 font-black uppercase text-xs mb-2">💰 Centralni Cjenovnik Trupaca</h3>
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-4 bg-emerald-900/10 p-4 rounded-2xl border border-emerald-500/30 mb-6">
                        <div className="min-w-0">
                            <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Šumarija</label>
                            <select value={formCjenovnik.sumarija_id} onChange={e=>setFormCjenovnik({...formCjenovnik, sumarija_id: e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-[10px] font-black uppercase border border-theme-border outline-none cursor-pointer">
                                <option value="">-- Odaberi --</option>{sumarije.map(s => <option key={s.id} value={s.id}>{s.naziv}</option>)}
                            </select>
                        </div>
                        <div className="min-w-0">
                            <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Vrsta</label>
                            <select value={formCjenovnik.vrsta_id} onChange={e=>setFormCjenovnik({...formCjenovnik, vrsta_id: e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-[10px] font-black uppercase border border-theme-border outline-none cursor-pointer">
                                <option value="">-- Odaberi --</option>{vrste.map(v => <option key={v.id} value={v.id}>{v.naziv}</option>)}
                            </select>
                        </div>
                        <div className="min-w-0">
                            <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Klasa</label>
                            <select value={formCjenovnik.klasa_id} onChange={e=>setFormCjenovnik({...formCjenovnik, klasa_id: e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-[10px] font-black uppercase border border-theme-border outline-none cursor-pointer">
                                <option value="">-- Odaberi --</option>{klase.map(k => <option key={k.id} value={k.id}>{k.naziv}</option>)}
                            </select>
                        </div>
                        <div className="min-w-0">
                            <label className="text-[8px] text-emerald-400 uppercase ml-2 block mb-1 font-black">Cijena (KM/m³)</label>
                            <div className="flex gap-2 w-full min-w-0">
                                <input type="number" value={formCjenovnik.cijena_po_m3} onChange={e=>setFormCjenovnik({...formCjenovnik, cijena_po_m3: e.target.value})} placeholder="0.00" className="flex-1 min-w-0 p-3 bg-theme-panel rounded-xl text-sm text-emerald-400 font-black border border-emerald-500/50 outline-none shadow-inner" />
                                <button onClick={snimiCjenovnik} className="shrink-0 bg-emerald-600 px-4 rounded-xl font-black text-white hover:bg-emerald-500">✓</button>
                            </div>
                        </div>
                    </div>

                    <div className="max-h-[350px] overflow-y-auto custom-scrollbar pr-2 space-y-2">
                        {cjenovnik.length === 0 && <p className="text-center text-slate-500 text-xs py-4 italic">Cjenovnik je prazan.</p>}
                        {cjenovnik.map(c => (
                            <div key={c.id} className="flex justify-between items-center bg-theme-panel p-3 border border-theme-border rounded-xl shadow-sm hover:border-emerald-500/50">
                                <div className="flex flex-col md:flex-row gap-2 md:items-center">
                                    <span className="text-xs font-black uppercase text-theme-text w-40 truncate">{c.sumarije?.naziv}</span>
                                    <span className="text-[10px] font-bold text-slate-400 bg-black/20 px-2 py-1 rounded uppercase">Vrsta: {c.vrste_drveta?.naziv}</span>
                                    <span className="text-[10px] font-bold text-slate-400 bg-black/20 px-2 py-1 rounded uppercase">Klasa: {c.klase_trupaca?.naziv}</span>
                                </div>
                                <div className="flex items-center gap-4">
                                    <span className="text-sm font-black text-emerald-400 drop-shadow-md">{c.cijena_po_m3} <span className="text-[10px]">KM/m³</span></span>
                                    <button onClick={()=>obrisiCjenovnik(c.id)} className="text-red-500 px-3 py-1 bg-red-900/20 rounded-lg font-black hover:bg-red-500 hover:text-white">✕</button>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

            </div>
        </div>
    );
}

function TabPrevoznici({ prikaziDialog, zatvoriDialog }) {
    const loggedUser = JSON.parse(typeof window !== 'undefined' ? localStorage.getItem('smart_timber_user') || '{}' : '{}');
    const [prevoznici, setPrevoznici] = useState([]);
    const [noviPrevoznik, setNoviPrevoznik] = useState('');

    useEffect(() => { load(); }, []);
    
    const load = async () => {
        const {data} = await supabase.from('prevoznici').select('*').order('naziv');
        setPrevoznici(data || []);
    };

    const zapisiU_Log = async (akcija, detalji) => { await supabase.from('sistem_audit_log').insert([{ korisnik: loggedUser.ime_prezime || 'Nepoznat', akcija, detalji }]); };

    const dodajPrevoznika = async () => {
        if(!noviPrevoznik.trim()) return toast.warning("Unesite naziv prevoznika!");
        const { error } = await supabase.from('prevoznici').insert([{ naziv: noviPrevoznik.trim().toUpperCase() }]);
        if (error) toast.error(formatDbError(error, 'Prevoznik'));
        else {
            await zapisiU_Log('DODAVANJE_PREVOZNIKA', `Dodan prevoznik: ${noviPrevoznik.trim().toUpperCase()}`);
            toast.success("Prevoznik uspješno dodan u bazu!");
            setNoviPrevoznik('');
            load();
        }
    };

    const obrisiPrevoznika = (id, naziv) => {
        prikaziDialog({
            tip: 'upozorenje',
            naslov: 'Brisanje Prevoznika',
            poruka: `Da li ste sigurni da želite obrisati prevoznika: ${naziv}?`,
            confirmText: '🗑️ OBRIŠI',
            cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                const { error } = await supabase.from('prevoznici').delete().eq('id', id);
                zatvoriDialog();
                if (error) return toast.error(formatDbError(error, 'Brisanje prevoznika'));
                await zapisiU_Log('BRISANJE_PREVOZNIKA', `Obrisan prevoznik: ${naziv}`);
                toast.info(`Prevoznik ${naziv} obrisan.`);
                load();
            },
            onCancel: zatvoriDialog
        });
    };

    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-in fade-in">
            <div className="bg-theme-card backdrop-blur-[var(--glass-blur)] p-6 rounded-box border border-theme-border shadow-xl space-y-6">
                <h3 className="text-amber-400 font-black uppercase text-xs mb-4">🚚 Dodavanje Prevoznika</h3>
                <div className="flex flex-col gap-4">
                    <input value={noviPrevoznik} onChange={e=>setNoviPrevoznik(e.target.value)} onKeyDown={e=>{if(e.key==='Enter') dodajPrevoznika()}} placeholder="Novi prevoznik (npr. TRANS-KOP)" className="w-full min-w-0 p-4 bg-theme-panel border border-theme-border rounded-xl text-sm text-theme-text outline-none focus:border-amber-500 uppercase font-black" />
                    <button onClick={dodajPrevoznika} className="w-full py-4 bg-amber-600 text-white font-black rounded-xl hover:bg-amber-500 shadow-lg uppercase text-xs">➕ Dodaj u Bazu</button>
                </div>
            </div>
            <div className="bg-theme-card backdrop-blur-[var(--glass-blur)] p-6 rounded-box border border-theme-border shadow-xl">
                <h3 className="text-slate-400 font-black uppercase text-xs mb-4">Trenutni Prevoznici ({prevoznici.length})</h3>
                <div className="space-y-2 max-h-[500px] overflow-y-auto pr-2 custom-scrollbar">
                    {prevoznici.map(p => (
                        <div key={p.id} className="flex justify-between items-center p-4 bg-theme-panel border border-theme-border rounded-xl group hover:border-amber-500/50 transition-all">
                            <span className="text-sm text-theme-text font-black uppercase">{p.naziv}</span>
                            <button onClick={() => obrisiPrevoznika(p.id, p.naziv)} className="text-[10px] text-red-400 bg-red-900/20 px-4 py-2 rounded-lg transition-all uppercase font-black hover:bg-red-500 hover:text-white">✕ Obriši</button>
                        </div>
                    ))}
                    {prevoznici.length === 0 && (
                        <div className="text-center p-10 border-2 border-dashed border-theme-border rounded-xl text-slate-500 text-xs font-bold">
                            Nema unesenih prevoznika u bazi.
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

function TabMasine({ prikaziDialog, zatvoriDialog }) {
    const loggedUser = JSON.parse(typeof window !== 'undefined' ? localStorage.getItem('smart_timber_user') || '{}' : '{}');
    const [masine, setMasine] = useState([]);
    const [masterOznake, setMasterOznake] = useState([]);
    const [novaMasterOznaka, setNovaMasterOznaka] = useState('');
    const [form, setForm] = useState({ id: null, naziv: '', cijena_sat: '', cijena_m3: '', atributi_paketa: [], dozvoljeni_moduli: [], dnevni_kapacitet_m3: 30 }); 
    const [isEditing, setIsEditing] = useState(false);

    useEffect(() => { load(); }, []);
    
    const load = async () => { 
        const {data: mData} = await supabase.from('masine').select('*').order('naziv'); setMasine(mData||[]); 
        const {data: oData} = await supabase.from('master_oznake').select('*').order('naziv'); setMasterOznake(oData ? oData.map(o => o.naziv) : []);
    };

    const zapisiU_Log = async (akcija, detalji) => { await supabase.from('sistem_audit_log').insert([{ korisnik: loggedUser.ime_prezime || 'Nepoznat', akcija, detalji }]); };

    const dodajUMaster = async () => {
        const val = novaMasterOznaka.trim().toUpperCase();
        if(!val) return;
        if(masterOznake.includes(val)) return toast.warning("Ova operacija već postoji u sistemu!");
        const {error} = await supabase.from('master_oznake').insert([{ naziv: val }]);
        if(error) return toast.error("Greška: " + error.message);
        toast.success(`Globalna operacija '${val}' dodana!`);
        setNovaMasterOznaka(''); load();
    };

    const obrisiIzMastera = (naziv) => {
        prikaziDialog({
            tip: 'upozorenje',
            naslov: 'Brisanje Globalne Operacije',
            poruka: `Da li ste sigurni da želite trajno obrisati operaciju '${naziv}' iz cijelog sistema?`,
            confirmText: '🗑️ TRAJNO OBRIŠI',
            cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                const { error } = await supabase.from('master_oznake').delete().eq('naziv', naziv);
                zatvoriDialog();
                if (error) return toast.error(formatDbError(error, 'Brisanje operacije'));
                setForm(prev => ({ ...prev, atributi_paketa: (prev.atributi_paketa || []).filter(o => o !== naziv) }));
                toast.info(`Operacija '${naziv}' obrisana.`);
                load();
            },
            onCancel: zatvoriDialog
        });
    };

    const toggleOznakaMasine = (oznaka) => {
        setForm(prev => {
            const ima = prev.atributi_paketa.includes(oznaka);
            return { ...prev, atributi_paketa: ima ? prev.atributi_paketa.filter(o => o !== oznaka) : [...prev.atributi_paketa, oznaka] };
        });
    };

    const pokreniIzmjenu = (m) => {
        setForm({ id: m.id, naziv: m.naziv, cijena_sat: m.cijena_sat || '', cijena_m3: m.cijena_m3 || '', atributi_paketa: m.atributi_paketa || [], dozvoljeni_moduli: m.dozvoljeni_moduli ? m.dozvoljeni_moduli.split(',').map(s => s.trim().toLowerCase()) : [], dnevni_kapacitet_m3: m.dnevni_kapacitet_m3 || 30 });
        setIsEditing(true); window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const ponistiIzmjenu = () => {
        setForm({ id: null, naziv: '', cijena_sat: '', cijena_m3: '', atributi_paketa: [], dozvoljeni_moduli: [], dnevni_kapacitet_m3: 30 }); setIsEditing(false);
    };

    const save = async () => {
        const cistNaziv = (form.naziv || '').trim();
        if (!cistNaziv) return toast.warning("Naziv mašine je obavezan!");

        const kapacitet = parseFloat(form.dnevni_kapacitet_m3);
        if (isNaN(kapacitet) || kapacitet <= 0) {
            return toast.error("Dnevni kapacitet mašine mora biti veći od 0 m³/dan!");
        }

        const cijenaSat = parseFloat(form.cijena_sat) || 0;
        const cijenaM3 = parseFloat(form.cijena_m3) || 0;
        if (cijenaSat < 0 || cijenaM3 < 0) {
            return toast.error("Cijena rada mašine ne može biti negativna!");
        }

        // Sigurno pretvaranje dozvoljeni_moduli u tekst (bilo da je niz ili već string)
        const moduliTekst = Array.isArray(form.dozvoljeni_moduli)
            ? form.dozvoljeni_moduli.join(', ')
            : (form.dozvoljeni_moduli || '');

        const payload = {
            naziv: cistNaziv,
            cijena_sat: cijenaSat,
            cijena_m3: cijenaM3,
            atributi_paketa: Array.isArray(form.atributi_paketa) ? form.atributi_paketa : [],
            dozvoljeni_moduli: moduliTekst,
            dnevni_kapacitet_m3: kapacitet
        };

        if (isEditing) {
            const { error } = await supabase.from('masine').update(payload).eq('id', form.id);
            if (error) return toast.error("Greška: " + error.message);
            await zapisiU_Log('IZMJENA_MASINE', `Ažurirana mašina: ${cistNaziv}`);
            toast.success("✅ Mašina uspješno ažurirana!");
        } else {
            const { error } = await supabase.from('masine').insert([payload]);
            if (error) return toast.error("Greška: " + error.message);
            await zapisiU_Log('DODAVANJE_MASINE', `Dodana mašina: ${cistNaziv}`);
            toast.success("✅ Nova mašina uspješno dodana!");
        }
        ponistiIzmjenu();
        load();
    };

    const obrisi = (id, naziv, e) => {
        e.stopPropagation();
        prikaziDialog({
            tip: 'upozorenje',
            naslov: 'Brisanje Mašine',
            poruka: `Da li ste sigurni da želite obrisati mašinu: ${naziv}?`,
            confirmText: '🗑️ OBRIŠI MAŠINU',
            cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                const { error } = await supabase.from('masine').delete().eq('id', id); 
                zatvoriDialog();
                if (error) return toast.error(formatDbError(error, 'Brisanje mašine'));
                if (isEditing && form.id === id) ponistiIzmjenu();
                await zapisiU_Log('BRISANJE_MASINE', `Obrisana mašina: ${naziv}`); 
                toast.info(`Mašina ${naziv} obrisana.`);
                load();
            },
            onCancel: zatvoriDialog
        });
    };

    return (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-in fade-in">
            <div className="lg:col-span-5 space-y-6">
                <div className={`p-6 rounded-box border shadow-2xl transition-all ${isEditing ? 'border-amber-500/50 bg-theme-panel' : 'border-theme-border bg-theme-card backdrop-blur-[var(--glass-blur)]'}`}>
                    <div className="flex justify-between items-center mb-6">
                        <h3 className={`${isEditing ? 'text-amber-500' : 'text-blue-500'} font-black uppercase text-xs`}>{isEditing ? '✏️ Ažuriranje Mašine' : '⚙️ Dodavanje Nove Mašine'}</h3>
                        {isEditing && <button onClick={ponistiIzmjenu} className="text-xs text-red-500 font-black bg-red-900/20 px-3 py-1 rounded-xl hover:bg-red-500 hover:text-white transition-all">Odustani ✕</button>}
                    </div>
                    <div className="grid grid-cols-1 gap-4">
                        <div><label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">* Naziv Mašine</label><input placeholder="npr. BRENTA 1" value={form.naziv} onChange={e=>setForm({...form, naziv:e.target.value})} className="w-full min-w-0 p-4 bg-theme-card rounded-xl text-sm font-black text-theme-text outline-none uppercase border border-theme-border focus:border-blue-500" /></div>
                        
                        <div>
                            <label className="text-[8px] text-amber-500 uppercase ml-2 block mb-1">Dnevni kapacitet proizvodnje (m³ / dan)</label>
                            <input type="number" placeholder="npr. 30" value={form.dnevni_kapacitet_m3} onChange={e=>setForm({...form, dnevni_kapacitet_m3:e.target.value})} className="w-full min-w-0 p-3 bg-amber-900/10 text-amber-400 font-black rounded-xl text-sm outline-none border border-amber-500/30 focus:border-amber-500" />
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <div><label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Cijena / Sat (KM)</label><input type="number" placeholder="0.00" value={form.cijena_sat} onChange={e=>setForm({...form, cijena_sat:e.target.value})} className="w-full min-w-0 p-3 bg-theme-card rounded-xl text-xs text-theme-text outline-none border border-theme-border focus:border-blue-500" /></div>
                            <div><label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Cijena / m³ (KM)</label><input type="number" placeholder="0.00" value={form.cijena_m3} onChange={e=>setForm({...form, cijena_m3:e.target.value})} className="w-full min-w-0 p-3 bg-theme-card rounded-xl text-xs text-theme-text outline-none border border-theme-border focus:border-blue-500" /></div>
                        </div>
                        <div className="mt-2 bg-theme-card p-4 rounded-xl border border-theme-border">
                            <label className="text-[10px] text-slate-500 uppercase font-black mb-3 block">Dozvoljeni Moduli (prikaz mašine)</label>
                            <div className="flex flex-wrap gap-4">
                                {['prorez', 'pilana', 'dorada'].map(modul => (
                                    <label key={modul} className="flex items-center gap-2 text-theme-text text-[10px] font-black cursor-pointer uppercase hover:text-theme-accent transition-colors bg-theme-panel px-3 py-2 rounded-lg border border-theme-border shadow-sm">
                                        <input type="checkbox" checked={form.dozvoljeni_moduli?.includes(modul) || false} onChange={(e) => { const trenutni = form.dozvoljeni_moduli || []; setForm({ ...form, dozvoljeni_moduli: e.target.checked ? [...trenutni, modul] : trenutni.filter(m => m !== modul) }); }} className="w-4 h-4 accent-blue-600 bg-theme-panel border-theme-border rounded" />
                                        {modul}
                                    </label>
                                ))}
                            </div>
                        </div>
                        <div className="pt-4 border-t border-theme-border mt-2">
                            <label className="text-[10px] text-slate-400 uppercase font-black mb-3 block">🏷️ Odobreni atributi / operacije za ovu mašinu:</label>
                            <div className="flex flex-wrap gap-2 mb-4">
                                {masterOznake.map(oznaka => {
                                    const aktivan = form.atributi_paketa.includes(oznaka);
                                    return (
                                        <div key={oznaka} className="flex items-center shadow-sm">
                                            <button onClick={() => toggleOznakaMasine(oznaka)} className={`px-3 py-2 rounded-l-xl text-[10px] font-black uppercase transition-all border-y border-l ${aktivan ? 'bg-emerald-600 border-emerald-400 text-white shadow-[0_0_10px_rgba(16,185,129,0.3)]' : 'bg-theme-card border-theme-border text-slate-500 hover:border-slate-500'}`}>{aktivan ? '✓ ' : '+ '} {oznaka}</button>
                                            <button onClick={() => obrisiIzMastera(oznaka)} className={`px-2 py-2 border-y border-r rounded-r-xl text-[10px] font-black transition-all ${aktivan ? 'bg-emerald-700 border-emerald-400 text-emerald-300 hover:text-white hover:bg-red-500' : 'bg-theme-panel border-theme-border text-slate-600 hover:text-red-500'}`} title="Trajno obriši iz sistema">✕</button>
                                        </div>
                                    );
                                })}
                            </div>
                            <div className="flex gap-2 w-full min-w-0 mt-4 bg-theme-card p-2 rounded-xl border border-theme-border shadow-inner">
                                <input value={novaMasterOznaka} onChange={e=>setNovaMasterOznaka(e.target.value)} onKeyDown={e=>{if(e.key==='Enter') dodajUMaster()}} placeholder="Nova globalna operacija..." className="flex-1 min-w-0 p-2 bg-transparent text-xs text-theme-text outline-none uppercase font-bold" />
                                <button onClick={dodajUMaster} className="shrink-0 px-5 bg-theme-accent rounded-lg text-white font-black hover:opacity-80 text-[10px] uppercase shadow-md">+ Baza</button>
                            </div>
                        </div>
                    </div>
                    <button onClick={save} className={`w-full py-4 text-white font-black rounded-xl text-xs shadow-lg uppercase transition-all mt-6 ${isEditing ? 'bg-amber-600 hover:bg-amber-500' : 'bg-theme-accent hover:opacity-80'}`}>{isEditing ? '✅ Ažuriraj Mašinu' : '➕ Dodaj Mašinu'}</button>
                </div>
            </div>

            <div className="lg:col-span-7 bg-theme-card backdrop-blur-[var(--glass-blur)] p-6 rounded-box border border-theme-border shadow-2xl">
                <h3 className="text-[10px] text-slate-400 font-black uppercase mb-4 tracking-widest">Spisak mašina</h3>
                <div className="max-h-[600px] overflow-y-auto pr-2 space-y-3 custom-scrollbar">
                    {masine.length === 0 && <p className="text-center text-slate-500 text-xs py-10 border-2 border-dashed border-theme-border rounded-xl">Nema unesenih mašina.</p>}
                    {masine.map(m => (
                        <div key={m.id} onClick={() => pokreniIzmjenu(m)} className={`flex flex-col p-4 border rounded-2xl cursor-pointer transition-all shadow-sm ${isEditing && form.id === m.id ? 'bg-theme-panel border-amber-500/50' : 'bg-theme-panel border-theme-border hover:border-blue-500/50'}`}>
                            <div className="flex justify-between items-start">
                                <div>
                                    <p className="font-black text-theme-text text-base">{m.naziv}</p>
                                    <p className="text-[10px] text-slate-400 mt-2">Kapacitet: <b className="text-amber-400">{m.dnevni_kapacitet_m3 || 30} m³</b> | Radni sat: <b className="text-emerald-400">{m.cijena_sat} KM</b> | Moduli: <b className="text-theme-accent">{m.dozvoljeni_moduli ? m.dozvoljeni_moduli.toUpperCase() : 'SVI'}</b></p>
                                </div>
                                <button onClick={(e)=>obrisi(m.id, m.naziv, e)} className="text-red-500 font-black px-4 py-3 bg-red-900/20 rounded-xl hover:bg-red-500 hover:text-white transition-all">✕ Obriši</button>
                            </div>
                            <div className="flex flex-wrap gap-1 mt-4 pt-3 border-t border-theme-border">
                                {(m.atributi_paketa || []).length === 0 ? (
                                    <span className="text-[9px] text-slate-500 font-bold italic">Nema dodijeljenih operacija</span>
                                ) : (
                                    (m.atributi_paketa || []).map(attr => <span key={attr} className="text-[8px] text-emerald-400 bg-emerald-900/20 border border-emerald-500/30 px-2 py-1 rounded-md font-black uppercase shadow-sm">{attr}</span>)
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

function TabKatalog({ prikaziDialog, zatvoriDialog }) {
    const loggedUser = JSON.parse(typeof window !== 'undefined' ? localStorage.getItem('smart_timber_user') || '{}' : '{}');
    const [katalog, setKatalog] = useState([]);
    const [form, setForm] = useState({ sifra: '', naziv: '', dimenzije: '', kategorija: '', default_jedinica: 'm3', cijena: '', m3: '', m2: '', m1: '', duzina: '', sirina: '', visina: '' });
    const [isEditing, setIsEditing] = useState(false);
    
    const [odabranaKategorija, setOdabranaKategorija] = useState('');
    const [novaGlobalnaCijena, setNovaGlobalnaCijena] = useState('');
    const [cijeneEditMap, setCijeneEditMap] = useState({}); 

    const [kategorijaZaMijenjanje, setKategorijaZaMijenjanje] = useState('');
    const [kategorijaNovaDestinacija, setKategorijaNovaDestinacija] = useState('');

    const [pretragaKataloga, setPretragaKataloga] = useState('');
    // 🟢 DODAN STATE ZA RADIO BUTTONE
    const [aktivniAlat, setAktivniAlat] = useState('dodavanje'); // 'dodavanje', 'cijene', 'kategorije'

    useEffect(() => { load(); }, []);
    
    const load = async () => { 
        const {data} = await supabase.from('katalog_proizvoda').select('*').order('sifra'); 
        setKatalog(data||[]); 
    };

    const filtriraniKatalog = useMemo(() => {
        if (!pretragaKataloga) return katalog;
        const term = pretragaKataloga.toLowerCase().trim();
        return katalog.filter(k => 
            k.sifra.toLowerCase().includes(term) || 
            k.naziv.toLowerCase().includes(term) || 
            (k.kategorija || '').toLowerCase().includes(term)
        );
    }, [katalog, pretragaKataloga]);

    const masovnoPrebaciKategoriju = () => {
        if (!kategorijaZaMijenjanje || !kategorijaNovaDestinacija) return toast.warning("Odaberite staru i unesite novu kategoriju!");
        if (kategorijaZaMijenjanje === kategorijaNovaDestinacija) return toast.warning("Kategorije su iste!");

        const proizvodiZaUpdate = katalog.filter(k => k.kategorija === kategorijaZaMijenjanje).map(p => ({ ...p, kategorija: kategorijaNovaDestinacija.toUpperCase() }));
        if (proizvodiZaUpdate.length === 0) return toast.warning("Nema proizvoda u staroj kategoriji!");

        prikaziDialog({
            tip: 'info',
            naslov: 'Masovno Prebacivanje Kategorija',
            poruka: `Da li ste sigurni da želite prebaciti SVIH ${proizvodiZaUpdate.length} proizvoda iz kategorije '${kategorijaZaMijenjanje}' u novu kategoriju '${kategorijaNovaDestinacija.toUpperCase()}'?`,
            confirmText: '🔀 PREBACI SVE',
            cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                const { error } = await supabase.from('katalog_proizvoda').upsert(proizvodiZaUpdate, { onConflict: 'sifra' });
                zatvoriDialog();
                if (error) return toast.error("Greška: " + error.message);

                await zapisiU_Log('MASOVNA_IZMJENA_KATEGORIJA', `Prebačeno ${proizvodiZaUpdate.length} iz ${kategorijaZaMijenjanje} u ${kategorijaNovaDestinacija}`);
                toast.success("✅ Kategorije su uspješno prebačene!");
                setKategorijaZaMijenjanje(''); setKategorijaNovaDestinacija('');
                load();
            },
            onCancel: zatvoriDialog
        });
    };

    const jedinstveneKategorije = useMemo(() => Array.from(new Set(katalog.map(k=>k.kategorija).filter(Boolean))), [katalog]);

    const proizvodiUKategoriji = useMemo(() => {
        if (!odabranaKategorija) return [];
        return katalog.filter(k => k.kategorija === odabranaKategorija);
    }, [odabranaKategorija, katalog]);

    useEffect(() => {
        const inicijalno = {};
        proizvodiUKategoriji.forEach(p => { inicijalno[p.sifra] = p.cijena; });
        setCijeneEditMap(inicijalno); setNovaGlobalnaCijena('');
    }, [proizvodiUKategoriji]);

    const zapisiU_Log = async (akcija, detalji) => { await supabase.from('sistem_audit_log').insert([{ korisnik: loggedUser.ime_prezime || 'Nepoznat', akcija, detalji }]); };

    const pokreniIzmjenu = (proizvod) => {
        setForm({
            sifra: proizvod.sifra, naziv: proizvod.naziv, kategorija: proizvod.kategorija || '',
            default_jedinica: proizvod.default_jedinica || 'm3', cijena: proizvod.cijena || '', m3: proizvod.m3 || '', 
            m2: proizvod.m2 || '', m1: proizvod.m1 || '', duzina: proizvod.duzina || '', sirina: proizvod.sirina || '', visina: proizvod.visina || ''
        });
        setAktivniAlat('dodavanje');
        setIsEditing(true); window.scrollTo({ top: 0, behavior: 'smooth' }); 
    };

    const ponistiIzmjenu = () => {
        setForm({ sifra: '', naziv: '', kategorija: '', default_jedinica: 'm3', cijena: '', m3: '', m2: '', m1: '', duzina: '', sirina: '', visina: '' });
        setIsEditing(false);
    };

    const izvrsiUpisProizvodaUBazu = async (payload) => {
        const cistPayload = {
            sifra: payload.sifra.trim().toUpperCase(),
            naziv: payload.naziv.trim(),
            kategorija: (payload.kategorija || 'Ostalo').trim(),
            default_jedinica: payload.default_jedinica || 'm3',
            cijena: parseFloat(payload.cijena),
            duzina: parseFloat(payload.duzina),
            sirina: parseFloat(payload.sirina),
            visina: parseFloat(payload.visina),
            m3: parseFloat(payload.m3) || parseFloat((( parseFloat(payload.visina)/100 ) * ( parseFloat(payload.sirina)/100 ) * ( parseFloat(payload.duzina)/100 )).toFixed(6)),
            m2: parseFloat(payload.m2) || parseFloat((( parseFloat(payload.sirina)/100 ) * ( parseFloat(payload.duzina)/100 )).toFixed(4)),
            m1: parseFloat(payload.m1) || parseFloat(( parseFloat(payload.duzina)/100 ).toFixed(2)),
            dokument_url: payload.dokument_url || null,
            dimenzije: `${parseFloat(payload.visina)}x${parseFloat(payload.sirina)}x${parseFloat(payload.duzina)}`
        };

        if (isEditing) {
            const { error } = await supabase.from('katalog_proizvoda').update(cistPayload).eq('sifra', cistPayload.sifra);
            if (error) return toast.error("Greška pri ažuriranju proizvoda: " + error.message);
            await zapisiU_Log('IZMJENA_KATALOGA', `Ažuriran artikal: ${cistPayload.sifra} - Cijena: ${cistPayload.cijena} KM`);
            toast.success(`✅ Proizvod ${cistPayload.sifra} uspješno ažuriran!`);
        } else {
            const { data: postojeci } = await supabase.from('katalog_proizvoda').select('sifra').eq('sifra', cistPayload.sifra).maybeSingle();
            if (postojeci) return toast.error(`Šifra proizvoda "${cistPayload.sifra}" već postoji u katalogu!`);

            const { error } = await supabase.from('katalog_proizvoda').insert([cistPayload]);
            if (error) return toast.error("Greška pri snimanju proizvoda: " + error.message);
            await zapisiU_Log('DODAVANJE_KATALOGA', `Dodan novi artikal: ${cistPayload.sifra}`);
            toast.success(`✅ Novi proizvod ${cistPayload.sifra} uspješno dodan!`);
        }
        ponistiIzmjenu();
        await load();
    };

    const snimiProizvod = async () => {
        if (!form.sifra || !form.naziv) return toast.warning("Šifra i Naziv proizvoda su obavezni!");

        const cijenaVal = parseFloat(form.cijena);
        if (isNaN(cijenaVal) || cijenaVal <= 0) {
            return toast.error("Cijena proizvoda mora biti veća od 0 KM! Negativne i nulte cijene nisu dozvoljene.");
        }

        const d = parseFloat(form.duzina);
        const s = parseFloat(form.sirina);
        const v = parseFloat(form.visina);
        if (isNaN(d) || d <= 0 || isNaN(s) || s <= 0 || isNaN(v) || v <= 0) {
            return toast.error("Sve dimenzije proizvoda (Debljina, Širina, Dužina u cm) moraju biti veće od 0!");
        }

        const payload = {
            ...form,
            sifra: form.sifra.trim().toUpperCase(),
            cijena: cijenaVal,
            m3: parseFloat(form.m3) || 0,
            m2: parseFloat(form.m2) || 0,
            m1: parseFloat(form.m1) || 0,
            duzina: d,
            sirina: s,
            visina: v
        };

        if (!isEditing && d > 0 && s > 0 && v > 0) {
            const duplikatDimenzija = katalog.find(k =>
                k.sifra !== payload.sifra &&
                parseFloat(k.duzina || 0) === d &&
                parseFloat(k.sirina || 0) === s &&
                parseFloat(k.visina || 0) === v
            );
            if (duplikatDimenzija) {
                return prikaziDialog({
                    tip: 'upozorenje',
                    naslov: '⚠️ Duplikat Dimenzija u Katalogu',
                    poruka: `Proizvod sa potpuno istim dimenzijama (${v}x${s}x${d} cm) već postoji u bazi!\n\nŠifra postojećeg: ${duplikatDimenzija.sifra}\nNaziv postojećeg: ${duplikatDimenzija.naziv}\n\nDa li ste sigurni da želite svejedno snimiti ovaj proizvod?`,
                    confirmText: '✅ DA, SVEJEDNO SNIMI',
                    cancelText: '✕ ODUSTANI',
                    onConfirm: () => {
                        zatvoriDialog();
                        izvrsiUpisProizvodaUBazu(payload);
                    },
                    onCancel: zatvoriDialog
                });
            }
        }

        await izvrsiUpisProizvodaUBazu(payload);
    };

    const obrisiProizvod = (sifra, naziv, e) => {
        e.stopPropagation();
        prikaziDialog({
            tip: 'upozorenje',
            naslov: 'Brisanje Proizvoda iz Kataloga',
            poruka: `Da li ste sigurni da želite trajno obrisati proizvod: ${sifra} - ${naziv}?`,
            confirmText: '🗑️ TRAJNO OBRIŠI',
            cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                const { error } = await supabase.from('katalog_proizvoda').delete().eq('sifra', sifra);
                zatvoriDialog();
                if (error) return toast.error(formatDbError(error, 'Brisanje proizvoda'));
                if (isEditing && form.sifra === sifra) ponistiIzmjenu();
                await zapisiU_Log('BRISANJE_PROIZVODA', `Obrisan proizvod: ${sifra}`); 
                toast.info(`Proizvod ${sifra} obrisan iz kataloga.`);
                load();
            },
            onCancel: zatvoriDialog
        });
    };

    const primijeniNaSveIspod = () => {
        const val = parseFloat(novaGlobalnaCijena);
        if (!Number.isFinite(val) || val <= 0) {
            return toast.error("Unesite ispravnu pozitivnu cijenu veću od 0 KM!");
        }
        const novoStanje = { ...cijeneEditMap };
        Object.keys(novoStanje).forEach(sifra => { novoStanje[sifra] = String(val); });
        setCijeneEditMap(novoStanje);
    };

    const snimiNoveCijeneBaza = () => {
        if (!odabranaKategorija) return;
        const podaciZaUpdate = [];
        for (const p of proizvodiUKategoriji) {
            const raw = cijeneEditMap[p.sifra];
            const parsed = raw === undefined || raw === '' ? parseFloat(p.cijena) : parseFloat(raw);
            if (!Number.isFinite(parsed) || parsed <= 0) {
                return toast.error(`Cijena za proizvod "${p.sifra}" mora biti veća od 0 KM!`);
            }
            podaciZaUpdate.push({ ...p, cijena: parsed });
        }
        prikaziDialog({
            tip: 'info',
            naslov: 'Masovno Ažuriranje Cijena',
            poruka: `Da li ste sigurni da želite ažurirati cijene za ${podaciZaUpdate.length} proizvoda u kategoriji "${odabranaKategorija}"?`,
            confirmText: '💾 SPASI NOVE CIJENE',
            cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                const { error } = await supabase.from('katalog_proizvoda').upsert(podaciZaUpdate, { onConflict: 'sifra' });
                zatvoriDialog();
                if (error) return toast.error(formatDbError(error, 'Masovno ažuriranje cijena'));
                await zapisiU_Log('MASOVNA_IZMJENA_CIJENA', `Izmijenjene cijene za kategoriju: ${odabranaKategorija}`); 
                toast.success("✅ Cijene su uspješno ažurirane!");
                setOdabranaKategorija(''); load();
            },
            onCancel: zatvoriDialog
        });
    };

    return (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-in fade-in">
            <div className="lg:col-span-5 space-y-6">
                {/* 🟢 OVDJE SU SADA RADIO KONTROLE */}
                <div className="bg-theme-card backdrop-blur-[var(--glass-blur)] p-2 rounded-2xl border border-theme-border shadow-md flex justify-between gap-1 overflow-x-auto custom-scrollbar">
                    <label className={`flex-1 flex justify-center items-center gap-2 px-3 py-3 rounded-xl cursor-pointer transition-all text-[10px] uppercase font-black whitespace-nowrap ${aktivniAlat === 'dodavanje' ? 'bg-blue-600 text-white shadow-lg' : 'text-slate-400 hover:bg-theme-panel'}`}>
                        <input type="radio" name="katalog_alat" value="dodavanje" checked={aktivniAlat === 'dodavanje'} onChange={() => setAktivniAlat('dodavanje')} className="hidden" />
                        ➕ Dodaj/Uredi
                    </label>
                    <label className={`flex-1 flex justify-center items-center gap-2 px-3 py-3 rounded-xl cursor-pointer transition-all text-[10px] uppercase font-black whitespace-nowrap ${aktivniAlat === 'cijene' ? 'bg-amber-600 text-white shadow-lg' : 'text-slate-400 hover:bg-theme-panel'}`}>
                        <input type="radio" name="katalog_alat" value="cijene" checked={aktivniAlat === 'cijene'} onChange={() => setAktivniAlat('cijene')} className="hidden" />
                        📈 Cijene
                    </label>
                    <label className={`flex-1 flex justify-center items-center gap-2 px-3 py-3 rounded-xl cursor-pointer transition-all text-[10px] uppercase font-black whitespace-nowrap ${aktivniAlat === 'kategorije' ? 'bg-emerald-600 text-white shadow-lg' : 'text-slate-400 hover:bg-theme-panel'}`}>
                        <input type="radio" name="katalog_alat" value="kategorije" checked={aktivniAlat === 'kategorije'} onChange={() => setAktivniAlat('kategorije')} className="hidden" />
                        🔀 Kategorije
                    </label>
                </div>

                {aktivniAlat === 'cijene' && (
                    <div className="bg-theme-card backdrop-blur-[var(--glass-blur)] p-6 rounded-box border border-amber-500/30 shadow-2xl animate-in slide-in-from-top-4">
                        <h3 className="text-amber-500 font-black uppercase text-xs mb-6">📈 Brza izmjena cijena (Kategorije)</h3>
                        <div className="grid grid-cols-1 gap-4 items-end border-b border-theme-border pb-6 mb-4">
                            <div>
                                <label className="text-[10px] text-slate-500 uppercase ml-2 block mb-2">1. Odaberi Kategoriju</label>
                                <select value={odabranaKategorija} onChange={e=>setOdabranaKategorija(e.target.value)} className="w-full min-w-0 p-4 bg-theme-panel rounded-xl text-sm text-theme-text border border-theme-border outline-none focus:border-amber-500 uppercase font-black cursor-pointer shadow-inner">
                                    <option value="" className="bg-theme-card text-theme-text">-- Odaberi --</option>
                                    {jedinstveneKategorije.map(k => <option key={k} value={k} className="bg-theme-card text-theme-text">{k}</option>)}
                                </select>
                            </div>
                            {odabranaKategorija && (
                                <div className="flex gap-2 items-center bg-theme-panel p-3 rounded-2xl border border-theme-border shadow-inner mt-2 w-full min-w-0">
                                    <div className="flex-1 min-w-0">
                                        <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Cijena za SVE u ovoj kategoriji</label>
                                        <input type="number" value={novaGlobalnaCijena} onChange={e=>setNovaGlobalnaCijena(e.target.value)} placeholder="0.00" className="w-full min-w-0 p-2 bg-transparent text-amber-400 font-black outline-none text-xl" />
                                    </div>
                                    <button onClick={primijeniNaSveIspod} className="shrink-0 bg-theme-card text-amber-500 border border-amber-500/30 hover:bg-amber-500 hover:text-white px-4 py-4 rounded-xl text-[10px] font-black uppercase transition-all shadow-md">👇 Primijeni na sve</button>
                                </div>
                            )}
                        </div>
                        {odabranaKategorija && proizvodiUKategoriji.length > 0 && (
                            <div className="animate-in slide-in-from-top-4">
                                <div className="max-h-60 overflow-y-auto pr-2 space-y-2 mb-4 custom-scrollbar">
                                    {proizvodiUKategoriji.map(p => (
                                        <div key={p.sifra} className="flex flex-col md:flex-row justify-between md:items-center bg-theme-panel p-3 rounded-xl border border-theme-border hover:border-slate-500 transition-all gap-3 shadow-sm">
                                            <div className="flex-1 min-w-0">
                                                <p className="text-theme-text text-xs font-black uppercase truncate">{p.sifra}</p>
                                                <p className="text-[10px] text-slate-400 mt-1 truncate">{p.naziv}</p>
                                            </div>
                                            <div className="flex items-center gap-3 w-full md:w-auto justify-end">
                                                <div className="text-right shrink-0">
                                                    <p className="text-[8px] text-slate-500 uppercase">Trenutna</p>
                                                    <p className="text-slate-300 font-bold text-xs">{p.cijena} KM</p>
                                                </div>
                                                <span className="text-slate-600">→</span>
                                                <div className="relative w-32 shrink-0">
                                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[9px] text-slate-500 font-bold">NOVA:</span>
                                                    <input type="number" value={cijeneEditMap[p.sifra] || ''} onChange={e => setCijeneEditMap({...cijeneEditMap, [p.sifra]: e.target.value})} className="w-full pl-12 pr-3 py-3 bg-theme-card border border-amber-500/50 rounded-lg text-amber-400 font-black outline-none focus:border-amber-400 shadow-inner" />
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                                <button onClick={snimiNoveCijeneBaza} className="w-full py-4 bg-amber-600 text-white px-6 rounded-xl font-black text-xs uppercase shadow-lg hover:bg-amber-500 transition-all border border-amber-400">💾 Spasi sve nove cijene u bazu</button>
                            </div>
                        )}
                    </div>
                )}

                {aktivniAlat === 'kategorije' && (
                    <div className="bg-theme-card backdrop-blur-[var(--glass-blur)] p-6 rounded-box border border-emerald-500/30 shadow-xl mb-6 animate-in slide-in-from-top-4">
                        <h3 className="text-emerald-500 font-black uppercase text-xs mb-4">🔀 Masovno Prebacivanje Kategorija</h3>
                        <div className="flex flex-col md:flex-row gap-4 items-end">
                            <div className="flex-1 w-full min-w-0">
                                <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">1. Iz stare kategorije</label>
                                <select value={kategorijaZaMijenjanje} onChange={e=>setKategorijaZaMijenjanje(e.target.value)} className="w-full min-w-0 p-4 bg-theme-panel rounded-xl text-sm text-theme-text border border-theme-border outline-none focus:border-emerald-500 uppercase font-black cursor-pointer shadow-inner">
                                    <option value="" className="bg-theme-card text-theme-text">-- Odaberi Staru --</option>
                                    {jedinstveneKategorije.map(k => <option key={k} value={k} className="bg-theme-card text-theme-text">{k}</option>)}
                                </select>
                            </div>
                            <span className="hidden md:block text-slate-500 font-black text-xl mb-3">→</span>
                            <div className="flex-1 w-full min-w-0 relative z-50">
                                <SettingsSearchable label="2. U novu kategoriju" value={kategorijaNovaDestinacija} onChange={setKategorijaNovaDestinacija} list={jedinstveneKategorije} placeholder="Unesi ili odaberi novu..." />
                            </div>
                            <button onClick={masovnoPrebaciKategoriju} className="shrink-0 bg-emerald-600 hover:bg-emerald-500 text-white w-full md:w-auto px-6 py-4 rounded-xl text-[10px] font-black uppercase shadow-lg transition-all h-[52px]">
                                Prebaci Sve
                            </button>
                        </div>
                    </div>
                )}
                
                {aktivniAlat === 'dodavanje' && (
                    <div className={`bg-theme-card backdrop-blur-[var(--glass-blur)] p-6 rounded-box border shadow-2xl space-y-4 transition-all animate-in slide-in-from-top-4 ${isEditing ? 'border-amber-500/50' : 'border-theme-border'}`}>
                        <div className="flex justify-between items-center mb-4">
                            <h3 className={`${isEditing ? 'text-amber-500' : 'text-blue-500'} font-black uppercase text-xs`}>{isEditing ? '✏️ Ažuriranje Proizvoda' : '➕ Dodaj Proizvod Ručno (Dimenzije u cm)'}</h3>
                            {isEditing && <button onClick={ponistiIzmjenu} className="text-xs text-red-500 font-black bg-red-900/20 px-3 py-1 rounded-xl hover:bg-red-500 hover:text-white">Odustani ✕</button>}
                        </div>

                        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                            <div className="col-span-2 md:col-span-4">
                                <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">* ŠIFRA</label>
                                <input value={form.sifra} disabled={isEditing} onChange={e=>setForm({...form, sifra: e.target.value.toUpperCase()})} className={`w-full min-w-0 p-4 rounded-xl text-sm text-theme-text uppercase font-black outline-none shadow-inner ${isEditing ? 'bg-theme-panel border border-theme-border opacity-50 cursor-not-allowed' : 'bg-theme-panel border border-blue-500/50 focus:border-blue-400'}`} />
                            </div>
                            <div className="col-span-2 md:col-span-4">
                                <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">* NAZIV</label>
                                <input value={form.naziv} onChange={e=>setForm({...form, naziv:e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text border border-theme-border outline-none focus:border-blue-500 shadow-inner" />
                            </div>
                            <div className="col-span-2 md:col-span-4 relative z-40">
                                <SettingsSearchable label="Kategorija (Odaberi ili Upiši novu)" value={form.kategorija} onChange={val => setForm({...form, kategorija: val})} list={jedinstveneKategorije} placeholder="Pronađi ili unesi novu..." />
                            </div>

                            <div className="col-span-2 min-w-0">
                                <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Def. Jedinica</label>
                                <select value={form.default_jedinica} onChange={e=>setForm({...form, default_jedinica:e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs font-black text-theme-text border border-theme-border outline-none focus:border-blue-500 shadow-inner cursor-pointer">
                                    <option value="m3" className="bg-theme-card text-theme-text">m³</option>
                                    <option value="m2" className="bg-theme-card text-theme-text">m²</option>
                                    <option value="m1" className="bg-theme-card text-theme-text">m1</option>
                                    <option value="kom" className="bg-theme-card text-theme-text">kom</option>
                                </select>
                            </div>
                            <div className="col-span-2 min-w-0">
                                <label className="text-[8px] text-emerald-500 uppercase ml-2 block mb-1 font-black">Cijena (KM)</label>
                                <input type="number" value={form.cijena} onChange={e=>setForm({...form, cijena:e.target.value})} className="w-full min-w-0 p-3 bg-emerald-900/20 border border-emerald-500/50 rounded-xl text-sm text-emerald-400 font-black outline-none text-center shadow-inner" />
                            </div>
                            
                            <div className="col-span-2 md:col-span-4 pt-3 border-t border-theme-border grid grid-cols-3 gap-3">
                                <div className="min-w-0"><label className="text-[8px] text-amber-500 uppercase block mb-1 font-black text-center">Deb/Vis (cm)</label><input type="number" value={form.visina} onChange={e=>setForm({...form, visina:e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-center text-amber-400 font-black border border-theme-border outline-none focus:border-amber-500 shadow-inner" /></div>
                                <div className="min-w-0"><label className="text-[8px] text-amber-500 uppercase block mb-1 font-black text-center">Širina (cm)</label><input type="number" value={form.sirina} onChange={e=>setForm({...form, sirina:e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-center text-amber-400 font-black border border-theme-border outline-none focus:border-amber-500 shadow-inner" /></div>
                                <div className="min-w-0"><label className="text-[8px] text-amber-500 uppercase block mb-1 font-black text-center">Dužina (cm)</label><input type="number" value={form.duzina} onChange={e=>setForm({...form, duzina:e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-center text-amber-400 font-black border border-theme-border outline-none focus:border-amber-500 shadow-inner" /></div>
                            </div>
                        </div>
                        <button onClick={snimiProizvod} className={`w-full py-5 text-white font-black rounded-xl text-xs shadow-lg uppercase transition-all mt-4 ${isEditing ? 'bg-amber-600 hover:bg-amber-500' : 'bg-blue-600 hover:bg-blue-500'}`}>
                            {isEditing ? '✅ Ažuriraj Proizvod' : '➕ Snimi u Katalog'}
                        </button>
                    </div>
                )}
            </div>

            {/* 🟢 DESNI PANEL SA NOVOM INTEGRISANOM UKREŠTENOM PRETRAGOM */}
            <div className="lg:col-span-7 bg-theme-card backdrop-blur-[var(--glass-blur)] p-6 rounded-box border border-theme-border shadow-2xl">
                <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 border-b border-theme-border pb-4 mb-4">
                    <div>
                        <h3 className="text-[10px] text-slate-400 font-black uppercase tracking-widest">Trenutni Katalog ({filtriraniKatalog.length} / {katalog.length} proizvoda)</h3>
                    </div>
                    <div className="w-full sm:w-64">
                        <input 
                            type="text" 
                            value={pretragaKataloga} 
                            onChange={e => setPretragaKataloga(e.target.value)} 
                            placeholder="🔍 PRETRAŽI PO ŠIFRI ILI NAZIVU..." 
                            className="w-full min-w-0 p-3 bg-theme-panel border border-theme-border rounded-xl text-xs text-theme-text font-black outline-none focus:border-blue-500 uppercase placeholder:text-slate-600 tracking-wider shadow-inner"
                            autoComplete="off"
                        />
                    </div>
                </div>

                <div className="space-y-3 max-h-[850px] overflow-y-auto pr-2 custom-scrollbar">
                    {filtriraniKatalog.length === 0 && (
                        <div className="text-center p-12 border-2 border-dashed border-theme-border rounded-2xl text-slate-500 font-bold uppercase tracking-widest text-xs bg-theme-panel/50">
                            Nema pronađenih artikala pod ovim kriterijem...
                        </div>
                    )}
                    {filtriraniKatalog.map(k => (
                        <div key={k.sifra} onClick={() => pokreniIzmjenu(k)} className="flex flex-col sm:flex-row justify-between sm:items-center p-4 bg-theme-panel border border-theme-border rounded-2xl cursor-pointer hover:border-blue-500/50 transition-all shadow-sm group">
                            <div>
                                <p className="text-theme-text text-sm font-black group-hover:text-theme-accent transition-colors">{k.sifra} <span className="text-theme-accent ml-2 group-hover:text-white transition-colors">{k.naziv}</span></p>
                                <p className="text-[10px] text-slate-400 uppercase mt-2 font-bold tracking-widest">Kat: {k.kategorija} <span className="mx-2 opacity-50">|</span> Dim: {k.visina}x{k.sirina}x{k.duzina} cm <span className="mx-2 opacity-50">|</span> Cijena: <b className="text-emerald-500 text-sm ml-1">{k.cijena} KM</b>/{k.default_jedinica}</p>
                            </div>
                            <button onClick={(e) => obrisiProizvod(k.sifra, k.naziv, e)} className="mt-3 sm:mt-0 text-red-500 font-black px-4 py-3 bg-red-900/20 hover:bg-red-600 hover:text-white rounded-xl transition-all uppercase text-[10px] shadow-sm">✕ Obriši</button>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

function TabKupci({ prikaziDialog, zatvoriDialog }) {
    const loggedUser = JSON.parse(typeof window !== 'undefined' ? localStorage.getItem('smart_timber_user') || '{}' : '{}');
    const [katalog, setKatalog] = useState([]);
    const [kupci, setKupci] = useState([]);
    const [form, setForm] = useState({ id: null, naziv: '', pdv: '', adresa: '', ukupni_rabat: '' });
    const [isEditing, setIsEditing] = useState(false);
    const [duplicateWarning, setDuplicateWarning] = useState(null);
    const kupacTimerRef = useRef(null);
    
    const [tempP_sifra, setTempP_sifra] = useState('');
    const [tempP_rabat, setTempP_rabat] = useState('');
    const [rabatiProizvodi, setRabatiProizvodi] = useState([]); 

    const [tempK_kat, setTempK_kat] = useState('');
    const [tempK_rabat, setTempK_rabat] = useState('');
    const [rabatiKategorije, setRabatiKategorije] = useState([]); 

    useEffect(() => { load(); }, []);
    const load = async () => {
        const {data: k} = await supabase.from('katalog_proizvoda').select('*').order('sifra'); setKatalog(k||[]);
        const {data: c} = await supabase.from('kupci').select('*').order('naziv'); setKupci(c||[]);
    };

    const jedinstveneKategorije = useMemo(() => Array.from(new Set(katalog.map(k=>k.kategorija).filter(Boolean))), [katalog]);

    const zapisiU_Log = async (akcija, detalji) => { await supabase.from('sistem_audit_log').insert([{ korisnik: loggedUser.ime_prezime || 'Nepoznat', akcija, detalji }]); };

    const handleNazivChange = (val) => {
        const upperVal = val.toUpperCase();
        setForm({...form, naziv: upperVal});
        setDuplicateWarning(null);
        if (kupacTimerRef.current) clearTimeout(kupacTimerRef.current);
        if (upperVal.length >= 3 && !isEditing) {
            kupacTimerRef.current = setTimeout(async () => { const { data } = await supabase.from('kupci').select('*').eq('naziv', upperVal).maybeSingle(); if (data) setDuplicateWarning(data); }, 2000);
        }
    };

    const pokreniIzmjenu = (kupac) => {
        const rabati = kupac.rabati_jsonb || {};
        const kontakt = rabati.kontakt || {};
        const rProizvodi = Object.entries(rabati.proizvodi || {}).map(([sifra, rabat]) => ({sifra, rabat}));
        const rKategorije = Object.entries(rabati.kategorije || {}).map(([kategorija, rabat]) => ({kategorija, rabat}));
        setForm({
            id: kupac.id,
            naziv: kupac.naziv,
            pdv: kupac.pdv_broj || '',
            adresa: kupac.adresa || '',
            ukupni_rabat: rabati.ukupni || '',
            kontakt_osoba: kontakt.osoba || '',
            telefon: kontakt.telefon || '',
            email: kontakt.email || '',
        });
        setRabatiProizvodi(rProizvodi); setRabatiKategorije(rKategorije);
        setIsEditing(true); setDuplicateWarning(null); window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const ponistiIzmjenu = () => {
        setForm({ id: null, naziv: '', pdv: '', adresa: '', ukupni_rabat: '', kontakt_osoba: '', telefon: '', email: '' }); setRabatiProizvodi([]); setRabatiKategorije([]); setIsEditing(false); setDuplicateWarning(null);
    };

    const addR_Proizvod = () => {
        if (!tempP_sifra || tempP_rabat === '' || tempP_rabat === null) return toast.warning("Odaberite proizvod i unesite procenat rabata!");
        const rVal = parseFloat(tempP_rabat);
        if (isNaN(rVal) || !isFinite(rVal) || rVal < 0 || rVal > 100) {
            return toast.error("Rabat po proizvodu mora biti između 0% i 100%!");
        }
        const bezDuplikata = rabatiProizvodi.filter(r => r.sifra !== tempP_sifra);
        setRabatiProizvodi([...bezDuplikata, { sifra: tempP_sifra, rabat: rVal }]);
        setTempP_sifra(''); setTempP_rabat('');
    };
    const remR_Proizvod = (idx) => setRabatiProizvodi(rabatiProizvodi.filter((_, i) => i !== idx));

    const addR_Kategorija = () => {
        if (!tempK_kat || tempK_rabat === '' || tempK_rabat === null) return toast.warning("Odaberite kategoriju i unesite procenat rabata!");
        const rVal = parseFloat(tempK_rabat);
        if (isNaN(rVal) || !isFinite(rVal) || rVal < 0 || rVal > 100) {
            return toast.error("Rabat po kategoriji mora biti između 0% i 100%!");
        }
        const bezDuplikata = rabatiKategorije.filter(r => r.kategorija !== tempK_kat);
        setRabatiKategorije([...bezDuplikata, { kategorija: tempK_kat, rabat: rVal }]);
        setTempK_kat(''); setTempK_rabat('');
    };
    const remR_Kategorija = (idx) => setRabatiKategorije(rabatiKategorije.filter((_, i) => i !== idx));

    const snimiKupca = async () => {
        if(!form.naziv) return toast.warning("Naziv kupca/firme je obavezan!");
        const ukupniR = form.ukupni_rabat === '' || form.ukupni_rabat === null ? 0 : parseFloat(form.ukupni_rabat);
        if (isNaN(ukupniR) || !isFinite(ukupniR) || ukupniR < 0 || ukupniR > 100) {
            return toast.error("Ukupni rabat kupca mora biti između 0% i 100%!");
        }
        for (const rp of rabatiProizvodi) {
            const v = parseFloat(rp.rabat);
            if (isNaN(v) || v < 0 || v > 100) return toast.error(`Neispravan rabat za proizvod ${rp.sifra} (dozvoljeno 0% – 100%)!`);
        }
        for (const rk of rabatiKategorije) {
            const v = parseFloat(rk.rabat);
            if (isNaN(v) || v < 0 || v > 100) return toast.error(`Neispravan rabat za kategoriju ${rk.kategorija} (dozvoljeno 0% – 100%)!`);
        }
        const rabati_json = {
            ukupni: ukupniR,
            proizvodi: rabatiProizvodi.reduce((acc, c) => ({...acc, [c.sifra]: parseFloat(c.rabat)}), {}),
            kategorije: rabatiKategorije.reduce((acc, c) => ({...acc, [c.kategorija]: parseFloat(c.rabat)}), {}),
            kontakt: {
                osoba: (form.kontakt_osoba || '').trim(),
                telefon: (form.telefon || '').trim(),
                email: (form.email || '').trim(),
            }
        };
        const payload = { naziv: form.naziv, pdv_broj: form.pdv, adresa: form.adresa, rabati_jsonb: rabati_json };
        if (isEditing) {
            const { data: updatedRows, error } = await supabase.from('kupci').update(payload).eq('id', form.id).select('id');
            if(error) return toast.error("Greška: " + error.message);
            if (!updatedRows || updatedRows.length === 0) {
                ponistiIzmjenu(); load();
                return toast.error("Kupac više ne postoji u bazi (vjerovatno je obrisan).");
            }
            await zapisiU_Log('IZMJENA_KUPCA', `Ažuriran kupac: ${form.naziv}`); 
            toast.success("✅ Kupac uspješno ažuriran!");
        } else {
            const { error } = await supabase.from('kupci').insert([payload]);
            if(error) return toast.error("Greška: " + error.message);
            await zapisiU_Log('DODAVANJE_KUPCA', `Dodan novi kupac: ${form.naziv}`); 
            toast.success("✅ Kupac uspješno snimljen u bazu!");
        }
        ponistiIzmjenu(); load();
    };

    const obrisiKupca = (id, naziv, e) => {
        e.stopPropagation();
        prikaziDialog({
            tip: 'upozorenje',
            naslov: 'Brisanje Kupca',
            poruka: `Da li ste sigurni da želite TRAJNO OBRISATI kupca: ${naziv}?`,
            confirmText: '🗑️ TRAJNO OBRIŠI',
            cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                const { error } = await supabase.from('kupci').delete().eq('id', id); 
                zatvoriDialog();
                if (error) return toast.error(formatDbError(error, 'Brisanje kupca'));
                if (isEditing && form.id === id) ponistiIzmjenu();
                toast.info(`Kupac ${naziv} obrisan.`);
                load();
                await zapisiU_Log('BRISANJE_KUPCA', `Obrisan kupac: ${naziv}`); 
            },
            onCancel: zatvoriDialog
        });
    };

    const ukupniRabatNum = form.ukupni_rabat === '' || form.ukupni_rabat === null ? 0 : Number(form.ukupni_rabat);
    const ukupniRabatNeispravan = form.ukupni_rabat !== '' && form.ukupni_rabat !== null && (isNaN(ukupniRabatNum) || !isFinite(ukupniRabatNum) || ukupniRabatNum < 0 || ukupniRabatNum > 100);
    const tempPRabatNum = tempP_rabat === '' || tempP_rabat === null ? null : Number(tempP_rabat);
    const tempPRabatNeispravan = tempPRabatNum !== null && (isNaN(tempPRabatNum) || !isFinite(tempPRabatNum) || tempPRabatNum < 0 || tempPRabatNum > 100);
    const tempKRabatNum = tempK_rabat === '' || tempK_rabat === null ? null : Number(tempK_rabat);
    const tempKRabatNeispravan = tempKRabatNum !== null && (isNaN(tempKRabatNum) || !isFinite(tempKRabatNum) || tempKRabatNum < 0 || tempKRabatNum > 100);

    return (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-in fade-in">
            <div className="lg:col-span-7 space-y-6">
                <div className={`bg-theme-card backdrop-blur-[var(--glass-blur)] p-6 rounded-box border shadow-2xl transition-all ${isEditing ? 'border-amber-500/50' : 'border-theme-border'}`}>
                    <div className="flex justify-between items-center mb-6">
                        <h3 className={`${isEditing ? 'text-amber-500' : 'text-amber-500'} font-black uppercase text-xs`}>{isEditing ? '✏️ Ažuriranje Kupca' : '🤝 Novi Kupac i Rabati'}</h3>
                        {isEditing && <button onClick={ponistiIzmjenu} className="text-xs text-red-500 font-black bg-red-900/20 px-3 py-1 rounded-xl hover:bg-red-500 hover:text-white transition-all shadow-sm">Odustani ✕</button>}
                    </div>
                    {duplicateWarning && (
                        <div className="bg-amber-900/30 border border-amber-500/50 p-4 rounded-2xl space-y-3 animate-in zoom-in-95 mb-4">
                            <h4 className="text-amber-500 font-black uppercase text-[10px]">⚠️ Upozorenje: Kupac već postoji u bazi!</h4>
                            <div className="text-theme-text text-xs bg-theme-card p-3 rounded-xl border border-theme-border">
                                <p><b>Firma:</b> {duplicateWarning.naziv} | <b>Adresa:</b> {duplicateWarning.adresa || 'N/A'}</p>
                                <p className="text-[10px] text-slate-400 mt-1">PDV: {duplicateWarning.pdv_broj || 'N/A'} | Ukupni Rabat: {duplicateWarning.rabati_jsonb?.ukupni || 0}%</p>
                            </div>
                            <div className="flex gap-2">
                                <button onClick={() => pokreniIzmjenu(duplicateWarning)} className="flex-1 bg-amber-600 text-white py-3 rounded-xl font-black text-[10px] uppercase shadow-lg hover:bg-amber-500">✏️ Ažuriraj ovog kupca</button>
                                <button onClick={() => { setForm({...form, naziv: ''}); setDuplicateWarning(null); }} className="flex-1 bg-slate-700 text-white py-3 rounded-xl font-black text-[10px] uppercase hover:bg-slate-600">✕ Otkaži unos</button>
                            </div>
                        </div>
                    )}
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-b border-theme-border pb-6 mb-6">
                        <div className="md:col-span-2">
                            <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">* Naziv Kupca / Firme</label>
                            <input value={form.naziv} onChange={e=>handleNazivChange(e.target.value)} disabled={isEditing} className={`w-full min-w-0 p-4 rounded-xl text-sm text-theme-text uppercase font-black outline-none shadow-inner ${isEditing ? 'bg-theme-panel border border-theme-border opacity-50 cursor-not-allowed' : 'bg-theme-panel border border-amber-500/50 focus:border-amber-400'}`} />
                        </div>
                        <div><label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">PDV Broj</label><input value={form.pdv} onChange={e=>setForm({...form, pdv:e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-theme-border focus:border-amber-500 shadow-inner" /></div>
                        <div><label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Adresa / Lokacija</label><input value={form.adresa} onChange={e=>setForm({...form, adresa:e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-theme-border focus:border-amber-500 shadow-inner" /></div>
                        <div><label className="text-[8px] text-emerald-500 uppercase ml-2 block mb-1 font-black">📱 Telefon / WhatsApp (za 1-klik slanje)</label><input value={form.telefon || ''} onChange={e=>setForm({...form, telefon:e.target.value})} placeholder="npr. +387 61 123 456" className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-emerald-500/40 focus:border-emerald-400 shadow-inner" /></div>
                        <div><label className="text-[8px] text-blue-400 uppercase ml-2 block mb-1 font-black">✉️ Email Kupca (za Ponude / Račune)</label><input type="email" value={form.email || ''} onChange={e=>setForm({...form, email:e.target.value})} placeholder="kupac@firma.ba" className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-blue-500/40 focus:border-blue-400 shadow-inner" /></div>
                        <div className="md:col-span-2"><label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">👤 Kontakt Osoba</label><input value={form.kontakt_osoba || ''} onChange={e=>setForm({...form, kontakt_osoba:e.target.value})} placeholder="Ime i prezime kontakt osobe..." className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-theme-border focus:border-amber-500 shadow-inner" /></div>
                        <div className="md:col-span-2 mt-2">
                            <label className="text-[10px] text-amber-500 uppercase ml-2 block mb-2 font-black">🌟 UKUPNI RABAT NA SVE PROIZVODE (%)</label>
                            <input type="number" min="0" max="100" step="0.1" value={form.ukupni_rabat} onChange={e=>setForm({...form, ukupni_rabat:e.target.value})} className={`w-full min-w-0 p-4 rounded-xl text-lg font-black outline-none text-center shadow-inner border ${ukupniRabatNeispravan ? 'bg-red-950/40 text-red-400 border-red-500 ring-2 ring-red-500/40' : 'bg-amber-900/20 text-amber-400 border-amber-500/50 focus:border-amber-400'}`} placeholder="0" />
                            {ukupniRabatNeispravan && (
                                <p data-testid="kupac-rabat-error" className="text-[10px] text-red-400 font-black uppercase mt-1.5 text-center">⚠️ Ukupni rabat mora biti između 0% i 100%!</p>
                            )}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* RABAT PROIZVODI */}
                        <div className="bg-theme-panel p-4 rounded-2xl border border-theme-border shadow-inner flex flex-col min-w-0">
                            <span className="text-[10px] text-slate-400 uppercase font-black mb-3 block">Specifični Rabat po Proizvodu (%)</span>
                            <div className="flex gap-2 items-end mb-3 w-full min-w-0">
                                <div className="flex-1 min-w-0"><KatalogSearchableDetail katalog={katalog} value={tempP_sifra} onChange={setTempP_sifra} /></div>
                                <input type="number" value={tempP_rabat} onChange={e=>setTempP_rabat(e.target.value)} placeholder="%" className="w-16 shrink-0 p-3 bg-theme-card rounded-xl text-xs text-theme-text border border-theme-border text-center focus:border-amber-500 outline-none font-black" />
                                <button onClick={addR_Proizvod} className="shrink-0 bg-theme-accent text-white px-4 py-3 rounded-xl font-black text-xs hover:opacity-80 shadow-md">+</button>
                            </div>
                            <div className="space-y-2 flex-1 overflow-y-auto pr-1 custom-scrollbar min-h-[150px] max-h-[250px]">
                                {rabatiProizvodi.map((r, i) => {
                                    const proizvod = katalog.find(k => k.sifra === r.sifra);
                                    return (
                                        <div key={i} className="text-[10px] text-blue-300 bg-blue-900/20 p-3 rounded-xl flex justify-between items-center border border-blue-500/30 shadow-sm">
                                            <div className="flex-1 min-w-0">
                                                <span className="font-black text-theme-text text-xs uppercase">{r.sifra}</span>
                                                {proizvod && (<div className="text-[9px] text-slate-400 mt-1"><span className="text-blue-400 font-bold uppercase">{proizvod.naziv}</span><br />Dim: {proizvod.visina}x{proizvod.sirina}x{proizvod.duzina} cm | <span className="text-theme-text font-bold">{proizvod.cijena} KM</span>/{proizvod.default_jedinica}</div>)}
                                            </div>
                                            <div className="flex items-center gap-3 ml-2 shrink-0">
                                                <span className="font-black text-amber-400 text-lg bg-black/40 px-2 py-1 rounded">{r.rabat}%</span>
                                                <button onClick={()=>remR_Proizvod(i)} className="text-red-500 hover:text-red-400 font-black px-3 py-2 bg-red-900/30 hover:bg-red-900/50 rounded-lg transition-colors">✕</button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {/* RABAT KATEGORIJE */}
                        <div className="bg-theme-panel p-4 rounded-2xl border border-theme-border shadow-inner flex flex-col min-w-0">
                            <span className="text-[10px] text-slate-400 uppercase font-black mb-3 block">Rabat po Kategoriji (%)</span>
                            <div className="flex gap-2 items-end mb-3 w-full min-w-0">
                                <div className="flex-1 min-w-0"><SettingsSearchable value={tempK_kat} onChange={setTempK_kat} list={jedinstveneKategorije} placeholder="Pronađi kat..." /></div>
                                <input type="number" value={tempK_rabat} onChange={e=>setTempK_rabat(e.target.value)} placeholder="%" className="w-16 shrink-0 p-3 bg-theme-card rounded-xl text-xs text-theme-text border border-theme-border text-center focus:border-amber-500 outline-none font-black" />
                                <button onClick={addR_Kategorija} className="shrink-0 bg-purple-600 border-purple-400 border text-white px-4 py-3 rounded-xl font-black text-xs hover:bg-purple-500 shadow-md">+</button>
                            </div>
                            <div className="space-y-2 flex-1 overflow-y-auto pr-1 custom-scrollbar min-h-[150px] max-h-[250px]">
                                {rabatiKategorije.map((r, i) => (
                                    <div key={i} className="text-[10px] text-purple-300 bg-purple-900/20 p-4 rounded-xl flex justify-between items-center border border-purple-500/30 shadow-sm">
                                        <span className="truncate">Kat: <b className="text-theme-text text-xs uppercase">{r.kategorija}</b></span>
                                        <div className="flex items-center gap-3 shrink-0">
                                            <span className="font-black text-amber-400 text-lg bg-black/40 px-2 py-1 rounded">{r.rabat}%</span>
                                            <button onClick={()=>remR_Kategorija(i)} className="text-red-500 hover:text-red-400 font-black px-3 py-2 bg-red-900/30 hover:bg-red-900/50 rounded-lg transition-colors">✕</button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                    <button disabled={ukupniRabatNeispravan || tempPRabatNeispravan || tempKRabatNeispravan} onClick={snimiKupca} className={`w-full py-5 text-white font-black rounded-xl uppercase text-sm shadow-xl mt-6 transition-all border disabled:opacity-40 disabled:cursor-not-allowed ${isEditing ? 'bg-amber-600 hover:bg-amber-500 border-amber-400' : 'bg-theme-accent hover:opacity-80 border-blue-400'}`}>{isEditing ? '✅ Ažuriraj Kupca' : '➕ Snimi Kupca u Bazu'}</button>
                </div>
            </div>

            <div className="lg:col-span-5 bg-theme-card backdrop-blur-[var(--glass-blur)] p-6 rounded-box border border-theme-border shadow-2xl">
                <h3 className="text-[10px] text-slate-400 font-black uppercase mb-4 tracking-widest">Lista Kupaca ({kupci.length})</h3>
                <div className="space-y-3 max-h-[800px] overflow-y-auto pr-2 custom-scrollbar">
                    {kupci.length === 0 && <p className="text-center text-slate-500 text-xs py-10 border-2 border-dashed border-theme-border rounded-xl">Nema unesenih kupaca.</p>}
                    {kupci.map(k => (
                        <div key={k.id} onClick={() => pokreniIzmjenu(k)} className={`flex justify-between items-center p-4 rounded-2xl cursor-pointer transition-all shadow-sm border ${isEditing && form.id === k.id ? 'bg-amber-900/20 border-amber-500/50' : 'bg-theme-panel border-theme-border hover:border-amber-500/50'}`}>
                            <div>
                                <p className="text-theme-text text-sm font-black uppercase">{k.naziv}</p>
                                <p className="text-[9px] text-slate-400 uppercase mt-2 font-bold tracking-widest leading-relaxed">
                                    Ukupni Rabat: <b className="text-amber-400 text-xs ml-1">{k.rabati_jsonb?.ukupni || 0}%</b> <br/> 
                                    Spec. proizvoda: <span className="text-theme-text">{Object.keys(k.rabati_jsonb?.proizvodi || {}).length}</span> | Kategorija: <span className="text-theme-text">{Object.keys(k.rabati_jsonb?.kategorije || {}).length}</span>
                                    {(k.rabati_jsonb?.kontakt?.telefon || k.rabati_jsonb?.kontakt?.email) && (
                                        <span className="block text-emerald-400/90 mt-1 normal-case tracking-normal">
                                            {[k.rabati_jsonb?.kontakt?.telefon && `📱 ${k.rabati_jsonb.kontakt.telefon}`, k.rabati_jsonb?.kontakt?.email && `✉️ ${k.rabati_jsonb.kontakt.email}`].filter(Boolean).join(' • ')}
                                        </span>
                                    )}
                                </p>
                            </div>
                            <div className="flex items-center gap-2 ml-2 shrink-0">
                                <button
                                    type="button"
                                    data-testid={`kupac-kartica-btn-${k.id}`}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        window.dispatchEvent(new CustomEvent('otvori_karticu_kupca', { detail: { kupacNaziv: k.naziv } }));
                                    }}
                                    className="text-emerald-400 font-black px-3 py-3 bg-emerald-900/20 hover:bg-emerald-600 hover:text-white border border-emerald-500/30 rounded-xl transition-all shadow-sm text-[10px] uppercase whitespace-nowrap"
                                    title="Finansijska kartica kupca, Aging 30/60/90 i kreditni limit"
                                >
                                    💳 Kartica / Limit
                                </button>
                                <button onClick={(e)=>obrisiKupca(k.id, k.naziv, e)} className="text-red-400 font-black px-4 py-3 bg-red-900/20 hover:bg-red-500 hover:text-white rounded-xl transition-all shadow-sm text-xs">✕</button>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

function TabRadnici({ prikaziDialog, zatvoriDialog, currentUser }) {
    const [radnici, setRadnici] = useState([]);
    const [editId, setEditId] = useState(null); 
    const [form, setForm] = useState({ ime_prezime: '', username: '', password: '', uloga: 'operater', bruto_satnica: '', preostalo_godisnjeg: 20, dozvole: [], qr_kod: '' });
    const [notifPravila, setNotifPravila] = useState({});
    const [savingMatrix, setSavingMatrix] = useState(false);

    const jeSuperadmin = currentUser?.uloga === 'superadmin';
    const SAMO_SUPERADMIN_DOZVOLE = [
        DOZVOLA_KREDITNI_LIMIT,
        DOZVOLA_POTVRDA_PONUDE,
        DOZVOLA_POTVRDA_OTPREMNICE,
    ];

    const sviModuliKategorisano = {
        "📦 PROIZVODNJA": ['Prijem trupaca', 'Prorez (Trupci)', 'Pilana (Izlaz)', 'Dorada (Ulaz/Izlaz)', 'Planiranje Proizvodnje', 'Planiranje (Samo Pregled)'],
        "💼 PRODAJA I WMS": ['Ponude', DOZVOLA_POTVRDA_PONUDE, 'Radni Nalozi', 'Otpremnice i Izdatnice', DOZVOLA_POTVRDA_OTPREMNICE, 'Računi', 'Reklamacije i Povrati'],
        "📊 NADZOR I LAGER": ['Kontrolni Toranj', 'Analitika', 'EKO / FSC / CBAM', 'Lager Paketa', 'Lager Trupaca', 'HR Dashboard', 'Prijava na Rad'],
        "💰 FINANSIJE": ['Blagajna (Keš)', DOZVOLA_KREDITNI_LIMIT],
        "⚙️ ŠIFARNICI (ADMIN)": ['Podešavanja', 'Baza Kupaca (Edit)', 'Katalog Proizvoda (Edit)']
    };
    const sviModuli = Object.values(sviModuliKategorisano).flat();

    useEffect(() => { load(); }, []);
    const load = async () => {
        const [{ data }, pravila] = await Promise.all([
            supabase.from('radnici').select('*').order('ime_prezime'),
            ucitajPravilaNotifikacija(true),
        ]);
        setRadnici(data || []);
        setNotifPravila(pravila || {});
    };

    const getUserMatrixKey = (r) => String(r?.username || r?.ime_prezime || '').trim().toLowerCase();

    const toggleMatrixRule = (r, katId) => {
        const uKey = getUserMatrixKey(r);
        if (!uKey) return;
        setNotifPravila((prev) => {
            const efektivno = getEfektivnaPravilaZaKorisnika(r, prev);
            const noviRed = { ...efektivno, [katId]: !efektivno[katId] };
            return { ...prev, [uKey]: noviRed };
        });
    };

    const postaviPresetZaKorisnika = (r, mod) => {
        const uKey = getUserMatrixKey(r);
        if (!uKey) return;
        const noviRed = {};
        NOTIF_KATEGORIJE.forEach((cat) => {
            if (mod === 'SVE') noviRed[cat.id] = true;
            else if (mod === 'SAMO_LICNE') noviRed[cat.id] = cat.id === 'LICNE_PORUKE';
            else noviRed[cat.id] = false;
        });
        setNotifPravila((prev) => ({ ...prev, [uKey]: noviRed }));
    };

    const spasiMatricuNotifikacija = async () => {
        setSavingMatrix(true);
        const { error } = await spasiPravilaNotifikacija(notifPravila);
        setSavingMatrix(false);
        if (error) return toast.error('Greška pri spašavanju matrice obavještenja: ' + error.message);
        toast.success('✅ Matrica obavještenja i odobrenja uspješno spašena za sve korisnike!');
    };

    const toggleDozvola = (modul) => {
        if (SAMO_SUPERADMIN_DOZVOLE.includes(modul) && !jeSuperadmin) {
            return toast.error('🔒 Ovo ovlaštenje smije dodijeliti ili ukinuti ISKLJUČIVO Superadmin!');
        }
        setForm(prev => {
            const imaDozvolu = prev.dozvole.includes(modul);
            return { ...prev, dozvole: imaDozvolu ? prev.dozvole.filter(m => m !== modul) : [...prev.dozvole, modul] };
        });
    };

    const pokreniEdit = (r) => {
        const iskoristeno = (r.godisnji_iskoristeno_radnik || 0) + (r.godisnji_iskoristeno_poslodavac || 0);
        const ukupnoGod = r.godisnji_ukupno ?? ((r.preostalo_godisnjeg ?? 20) + iskoristeno);
        setForm({ ime_prezime: r.ime_prezime, username: r.username, password: r.password, uloga: r.uloga, bruto_satnica: r.bruto_satnica, preostalo_godisnjeg: ukupnoGod, dozvole: r.dozvole || [], qr_kod: r.qr_kod || '' });
        setEditId(r.id); window.scrollTo({ top: 0, behavior: 'smooth' }); 
    };

    const ponistiEdit = () => { setForm({ ime_prezime: '', username: '', password: '', uloga: 'operater', bruto_satnica: '', preostalo_godisnjeg: 20, dozvole: [], qr_kod: '' }); setEditId(null); };

    const snimi = async () => {
        if (!form.ime_prezime || !form.username || (!editId && !form.password)) {
            return toast.warning("Popunite Ime, Username i Password radnika!");
        }

        const satnica = parseFloat(form.bruto_satnica || 0);
        if (satnica < 0) {
            return toast.error("Satnica radnika ne može biti negativna!");
        }

        const godisnjiUkupno = parseInt(form.preostalo_godisnjeg || 0);
        if (godisnjiUkupno < 0) {
            return toast.error("Broj dana godišnjeg odmora ne može biti negativan!");
        }

        const postojeci = editId ? radnici.find(r => r.id === editId) : null;
        const iskoristeno = (postojeci?.godisnji_iskoristeno_radnik || 0) + (postojeci?.godisnji_iskoristeno_poslodavac || 0);
        const preostaloIzracunato = Math.max(0, godisnjiUkupno - iskoristeno);

        // Sprječava pucanje UNIQUE (qr_kod) constrainta kada je qr_kod prazan string ""
        const siguranQrKod = (form.qr_kod && form.qr_kod.trim() !== '')
            ? form.qr_kod.trim()
            : (postojeci?.qr_kod || `RAD-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`);

        // Sigurnosna zaštita: samo Superadmin smije dodijeliti ili ukinuti posebna ovlaštenja (Kreditni Limiti, Potvrda Ponuda, Potvrda Otpremnica)!
        let finalneDozvole = Array.isArray(form.dozvole) ? [...form.dozvole] : [];
        if (!jeSuperadmin) {
            finalneDozvole = finalneDozvole.filter(d => !SAMO_SUPERADMIN_DOZVOLE.includes(d));
            SAMO_SUPERADMIN_DOZVOLE.forEach((posebnaDozvola) => {
                if (Array.isArray(postojeci?.dozvole) && postojeci.dozvole.includes(posebnaDozvola)) {
                    finalneDozvole.push(posebnaDozvola);
                }
            });
        }

        const payload = {
            ime_prezime: form.ime_prezime.trim(),
            username: form.username.trim().toLowerCase(),
            uloga: form.uloga || 'operater',
            bruto_satnica: satnica,
            godisnji_ukupno: godisnjiUkupno,
            preostalo_godisnjeg: preostaloIzracunato,
            dozvole: finalneDozvole,
            qr_kod: siguranQrKod
        };
        if (form.password && String(form.password).trim() !== '') {
            payload.password = form.password;
        } else if (!editId) {
            return toast.warning("Unesite lozinku za novog radnika!");
        }

        if (editId) {
            const { error } = await supabase.from('radnici').update(payload).eq('id', editId);
            if (error) return toast.error(formatDbError(error, 'Radnik'));
            toast.success("✅ Radnik uspješno ažuriran!");
        } else {
            const { error } = await supabase.from('radnici').insert([payload]);
            if (error) return toast.error(formatDbError(error, 'Radnik'));
            toast.success("✅ Novi radnik uspješno kreiran!");
        }
        ponistiEdit();
        await load();
    };

    const obrisiRadnika = (r) => {
        prikaziDialog({
            tip: 'upozorenje',
            naslov: 'Brisanje Radnika',
            poruka: `Da li ste sigurni da želite obrisati radnika ${r.ime_prezime}?`,
            confirmText: '🗑️ OBRIŠI RADNIKA',
            cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                const { error } = await supabase.from('radnici').delete().eq('id', r.id);
                zatvoriDialog();
                if (error) return toast.error(formatDbError(error, 'Brisanje radnika'));
                if (editId === r.id) ponistiEdit();
                toast.info(`Radnik ${r.ime_prezime} obrisan.`);
                load();
            },
            onCancel: zatvoriDialog
        });
    };

    const printAkreditaciju = (r) => {
        const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        const logo = localStorage.getItem('saas_app_logo') || '';
        const appName = esc(localStorage.getItem('saas_app_name') || 'SmartERP');
        const kodZaQR = r.qr_kod || r.username; 
        const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(kodZaQR)}&color=0f172a`;
        const imeEsc = esc(r.ime_prezime);

        const printWindow = window.open('', '', 'width=800,height=800');
        if (!printWindow) {
            return toast.error("Preglednik je blokirao iskačući prozor za štampanje ID kartice (Popup Blocker).");
        }
        printWindow.document.write(`
            <html><head><title>ID Kartica - ${imeEsc}</title>
            <style>
                body { font-family: 'Arial', sans-serif; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; background: #f1f5f9; }
                .id-card { width: 54mm; height: 86mm; background: white; border-radius: 8px; box-shadow: 0 4px 10px rgba(0,0,0,0.1); border: 2px solid #cbd5e1; overflow: hidden; position: relative; text-align: center; }
                .header { background: #1e293b; color: white; padding: 15px 10px; border-bottom: 4px solid #3b82f6; }
                .header img { max-width: 100%; max-height: 30px; object-fit: contain; }
                .header h2 { margin: 0; font-size: 14px; font-weight: 900; letter-spacing: 1px; text-transform: uppercase; }
                .photo-area { width: 60px; height: 60px; background: #e2e8f0; border-radius: 50%; margin: 15px auto 10px; display: flex; align-items: center; justify-content: center; border: 3px solid white; box-shadow: 0 2px 5px rgba(0,0,0,0.1); font-size: 24px; font-weight: bold; color: #64748b; }
                .name { font-size: 14px; font-weight: 900; color: #0f172a; margin: 0 0 2px 0; text-transform: uppercase; }
                .role { font-size: 10px; color: #3b82f6; font-weight: bold; text-transform: uppercase; margin: 0 0 15px 0; }
                .qr-container { padding: 10px; background: white; width: fit-content; margin: 0 auto; border-radius: 8px; border: 1px dashed #cbd5e1; }
                .qr-code { width: 90px; height: 90px; }
                .footer { position: absolute; bottom: 0; width: 100%; background: #f8fafc; padding: 5px; font-size: 8px; color: #64748b; font-weight: bold; border-top: 1px solid #e2e8f0; }
            </style>
            </head><body>
                <div class="id-card">
                    <div class="header">
                        ${logo ? `<img src="${esc(logo)}" />` : `<h2>${appName}</h2>`}
                    </div>
                    <div class="photo-area">${esc((r.ime_prezime || '?').charAt(0))}</div>
                    <h3 class="name">${imeEsc}</h3>
                    <p class="role">${r.uloga === 'admin' || r.uloga === 'superadmin' ? 'Uprava / Šef' : 'Zaposlenik'}</p>
                    <div class="qr-container">
                        <img src="${qrUrl}" class="qr-code" />
                    </div>
                    <div class="footer">ID: ${esc(kodZaQR)}</div>
                </div>
                <script>setTimeout(() => { window.print(); }, 1000);</script>
            </body></html>
        `);
        printWindow.document.close();
    };

    return (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-in fade-in">
            <div className="lg:col-span-5 space-y-6">
                <div className={`p-6 rounded-box border shadow-2xl transition-all ${editId ? 'bg-blue-900/10 border-blue-500/50' : 'bg-theme-card backdrop-blur-[var(--glass-blur)] border-theme-border'}`}>
                    <div className="flex justify-between items-center mb-6">
                        <h3 className="text-blue-500 font-black uppercase text-xs tracking-widest">{editId ? `✏️ Uređivanje: ${form.ime_prezime}` : `👷‍♂️ Dodaj Novog Radnika`}</h3>
                        {editId && <button onClick={ponistiEdit} className="text-red-400 hover:text-white text-[10px] font-black uppercase bg-red-900/30 px-3 py-1.5 rounded-lg border border-red-500/30 transition-colors">✕ Poništi</button>}
                    </div>
                    <div className="grid grid-cols-1 gap-4">
                        <div><label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">* Ime i Prezime</label><input placeholder="npr. Džemal Ahmedbašić" value={form.ime_prezime} onChange={e=>setForm({...form, ime_prezime:e.target.value})} className="w-full min-w-0 p-4 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-theme-border focus:border-blue-500 font-black uppercase" /></div>
                        
                        <div className="grid grid-cols-2 gap-3">
                            <div><label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Korisničko ime (Login)</label><input placeholder="dzemal" value={form.username} onChange={e=>setForm({...form, username:e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-theme-border focus:border-blue-500 lowercase font-mono" /></div>
                            <div><label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Šifra (Lozinka)</label><input placeholder="***" value={form.password} onChange={e=>setForm({...form, password:e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-theme-border focus:border-blue-500 font-mono" /></div>
                        </div>

                        {/* NOVO: QR KOD POLJE */}
                        <div className="bg-blue-900/10 border border-blue-500/30 p-3 rounded-xl shadow-inner">
                            <label className="text-[8px] text-blue-400 uppercase ml-2 block mb-1 font-black">Serijski broj kartice / QR Kod (Za Kiosk skener)</label>
                            <input value={form.qr_kod} onChange={e=>setForm({...form, qr_kod:e.target.value})} placeholder="Skenirajte karticu u ovo polje..." className="w-full min-w-0 p-3 bg-theme-card rounded-lg text-xs text-blue-400 font-black outline-none border border-blue-500/50 uppercase tracking-widest text-center" />
                            <p className="text-[8px] text-slate-500 text-center mt-1">Ako ostavite prazno, sistem će automatski generisati jedinstveni QR kod (RAD-...).</p>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <div>
                                <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Uloga</label>
                                <select value={form.uloga} onChange={e=>setForm({...form, uloga:e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-theme-border focus:border-blue-500 font-black uppercase cursor-pointer">
                                    <option value="operater">Operater</option>
                                    <option value="manager">Menadžer</option>
                                    <option value="admin">Šef (Admin)</option>
                                    <option value="superadmin">Superadmin</option>
                                </select>
                            </div>
                            <div><label className="text-[8px] text-emerald-500 uppercase ml-2 block mb-1 font-black">Bruto satnica</label><input type="number" placeholder="KM/h" value={form.bruto_satnica} onChange={e=>setForm({...form, bruto_satnica:e.target.value})} className="w-full min-w-0 p-3 bg-emerald-900/10 rounded-xl text-xs text-emerald-400 outline-none border border-emerald-500/30 focus:border-emerald-400 text-center font-black" /></div>
                            <div><label className="text-[8px] text-blue-400 uppercase ml-2 block mb-1 font-black">Godišnji odmor</label><input type="number" placeholder="Dani" value={form.preostalo_godisnjeg} onChange={e=>setForm({...form, preostalo_godisnjeg:e.target.value})} className="w-full min-w-0 p-3 bg-blue-900/10 rounded-xl text-xs text-blue-400 outline-none border border-blue-500/30 focus:border-blue-400 text-center font-black" /></div>
                        </div>

                        <div className="mt-4 bg-theme-panel p-4 rounded-2xl border border-theme-border shadow-inner">
                            <label className="text-[10px] text-slate-400 uppercase font-black mb-4 block border-b border-theme-border pb-2">🔐 Odobreni Moduli (Dozvole pristupa):</label>
                            
                            <div className="space-y-4">
                                {Object.entries(sviModuliKategorisano).map(([kategorija, moduli]) => (
                                    <div key={kategorija}>
                                        <h4 className="text-[9px] text-theme-accent uppercase font-black mb-2">{kategorija}</h4>
                                        <div className="flex flex-wrap gap-2">
                                            {moduli.map(modul => {
                                                const aktivan = form.dozvole.includes(modul);
                                                const jeSamoSuperadmin = SAMO_SUPERADMIN_DOZVOLE.includes(modul);
                                                const zakljucano = jeSamoSuperadmin && !jeSuperadmin;
                                                return (
                                                    <button
                                                        key={modul}
                                                        type="button"
                                                        disabled={zakljucano}
                                                        title={jeSamoSuperadmin ? `👑 Samo Superadmin može dodijeliti ili ukinuti ovlaštenje: ${modul}` : modul}
                                                        onClick={(e) => { e.preventDefault(); toggleDozvola(modul); }}
                                                        className={`px-3 py-2 rounded-xl text-[10px] font-black uppercase transition-all border ${
                                                            zakljucano
                                                                ? 'bg-theme-card/40 border-amber-500/30 text-slate-500 opacity-60 cursor-not-allowed'
                                                                : aktivan
                                                                    ? (jeSamoSuperadmin ? 'bg-amber-600 border-amber-400 text-white shadow-[0_0_10px_rgba(245,158,11,0.4)]' : 'bg-emerald-600 border-emerald-400 text-white shadow-[0_0_10px_rgba(16,185,129,0.3)]')
                                                                    : 'bg-theme-card border-theme-border text-slate-500 hover:border-slate-400'
                                                        }`}
                                                    >
                                                        {jeSamoSuperadmin ? (zakljucano ? '🔒 ' : '👑 ') : ''}{aktivan ? '✓ ' : '+ '} {modul}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                    <button onClick={snimi} className="w-full py-5 mt-6 bg-theme-accent text-white font-black rounded-xl uppercase text-sm shadow-xl hover:opacity-80 transition-all">{editId ? '✅ Ažuriraj Radnika' : '✅ Snimi Novog Radnika'}</button>
                </div>
            </div>

            <div className="lg:col-span-7 bg-theme-card backdrop-blur-[var(--glass-blur)] p-6 rounded-box border border-theme-border shadow-2xl">
                <h3 className="text-[10px] text-slate-400 font-black uppercase mb-4 tracking-widest">Svi Radnici u sistemu ({radnici.length})</h3>
                <div className="space-y-3 max-h-[800px] overflow-y-auto pr-2 custom-scrollbar">
                    {radnici.length === 0 && <p className="text-center text-slate-500 text-xs py-10 border-2 border-dashed border-theme-border rounded-xl">Nema unesenih radnika.</p>}
                    {radnici.map(r => (
                        <div key={r.id} className={`flex flex-col md:flex-row justify-between md:items-start p-5 border rounded-2xl gap-4 transition-all shadow-sm ${editId === r.id ? 'bg-blue-900/10 border-blue-500/50' : 'bg-theme-panel border-theme-border hover:border-slate-500'}`}>
                            <div className="flex-1">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 bg-theme-card rounded-xl border border-theme-border flex items-center justify-center font-black text-lg text-theme-accent">{r.ime_prezime.charAt(0)}</div>
                                    <div>
                                        <p className="text-theme-text text-base font-black uppercase">{r.ime_prezime}</p>
                                        <p className="text-slate-500 text-[10px] font-bold mt-0.5">@{r.username} {r.qr_kod && <span className="ml-2 bg-blue-900/40 text-blue-400 px-2 py-0.5 rounded border border-blue-500/30">QR: {r.qr_kod}</span>}</p>
                                    </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-3 mt-4 text-[10px] text-slate-400 uppercase font-bold tracking-widest">
                                    <span className={`px-2 py-1 rounded border shadow-sm ${r.uloga === 'admin' ? 'bg-amber-900/30 text-amber-500 border-amber-500/30' : 'bg-blue-900/30 text-blue-400 border-blue-500/30'}`}>{r.uloga}</span>
                                    <span>Satnica: <b className="text-emerald-400 text-xs ml-1">{r.bruto_satnica} KM</b></span>
                                    <span className="opacity-50">|</span>
                                    <span>Godišnji: <b className="text-blue-400 text-xs ml-1">{r.preostalo_godisnjeg} d</b></span>
                                </div>
                                <div className="flex flex-wrap gap-1.5 mt-3 pt-3 border-t border-theme-border/50">
                                    {(r.dozvole || []).length === 0 ? ( <span className="text-[8px] text-red-500 font-bold italic">NEMA DOZVOLA</span> ) : ( (r.dozvole || []).map(d => ( <span key={d} className="text-[8px] text-emerald-400 bg-emerald-900/10 border border-emerald-500/30 px-2 py-1 rounded uppercase font-black shadow-sm">{d}</span> )) )}
                                </div>
                            </div>
                            <div className="flex flex-wrap md:flex-col gap-2 w-full md:w-auto">
                                {/* NOVO DUGME ZA PRINTANJE KARTICE */}
                                <button onClick={() => printAkreditaciju(r)} className="flex-1 md:flex-none text-theme-text font-black px-4 py-2 bg-theme-card hover:bg-white hover:text-black rounded-xl transition-all border border-slate-600 uppercase text-[9px] shadow-sm">🖨️ ID Kartica</button>
                                <button onClick={() => pokreniEdit(r)} className="flex-1 md:flex-none text-blue-400 font-black px-4 py-3 bg-blue-900/20 hover:bg-blue-600 hover:text-white rounded-xl transition-all border border-blue-500/30 uppercase text-[10px] shadow-sm">✎ Uredi</button>
                                <button onClick={() => obrisiRadnika(r)} className="flex-1 md:flex-none text-red-400 font-black px-4 py-3 bg-red-900/20 hover:bg-red-600 hover:text-white rounded-xl transition-all border border-red-500/30 uppercase text-[10px] shadow-sm">✕ Obriši</button>
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            {/* 🔔 MATRICA OBAVJEŠTENJA I ODOBRENJA PO KORISNIKU (NEZAVISNA OD DOZVOLA PRISTUPA MODULIMA) */}
            <div data-testid="notif-matrix-section" className="lg:col-span-12 bg-theme-card backdrop-blur-[var(--glass-blur)] p-6 rounded-box border-2 border-theme-accent/40 shadow-2xl space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-theme-border pb-4">
                    <div>
                        <h3 className="text-sm font-black uppercase tracking-widest text-theme-text flex items-center gap-2">
                            <span>🔔</span> Matrica Obavještenja i Odobrenja po Korisniku
                        </h3>
                        <p className="text-xs text-theme-muted font-medium mt-1">
                            Kvačice u ovoj matrici imaju prednost iznad dozvola pristupa — npr. ako radnik ima pristup <b>Ponudama</b>, a ovdje isključite <b>Rabat</b> ili <b>Ponuda/RN</b>, taj radnik NEĆE dobijati te obavijesti ni u zvoncu, ni kao popup, ni kao Push notifikaciju.
                        </p>
                    </div>
                    <button
                        type="button"
                        data-testid="save-notif-matrix-btn"
                        disabled={savingMatrix}
                        onClick={spasiMatricuNotifikacija}
                        className="shrink-0 px-6 py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white font-black uppercase text-xs rounded-xl shadow-lg transition-all disabled:opacity-50"
                    >
                        {savingMatrix ? '⏳ Spašavam...' : '💾 Spasi Matricu Obavještenja'}
                    </button>
                </div>

                <div className="overflow-x-auto custom-scrollbar">
                    <table className="w-full text-left border-collapse min-w-[820px]">
                        <thead>
                            <tr className="border-b border-theme-border text-[9px] uppercase font-black text-theme-muted">
                                <th className="py-3 px-3 sticky left-0 bg-theme-card z-10">Korisnik / Uloga</th>
                                {NOTIF_KATEGORIJE.map((cat) => (
                                    <th key={cat.id} className="py-3 px-2 text-center" title={cat.opis}>
                                        <span className="block text-sm mb-0.5">{cat.ikona}</span>
                                        <span>{cat.kratki}</span>
                                    </th>
                                ))}
                                <th className="py-3 px-2 text-right">Brze opcije</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-theme-border/60">
                            {radnici.map((r) => {
                                const efektivno = getEfektivnaPravilaZaKorisnika(r, notifPravila);
                                const uKey = getUserMatrixKey(r);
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
                                                <td key={cat.id} className="py-2.5 px-2 text-center">
                                                    <button
                                                        type="button"
                                                        data-testid={`matrix-cell-${uKey}-${cat.id}`}
                                                        aria-pressed={checked}
                                                        onClick={() => toggleMatrixRule(r, cat.id)}
                                                        title={`${r.ime_prezime} — ${cat.naziv}: ${checked ? 'UKLJUČENO (klikni za isključivanje)' : 'ISKLJUČENO (klikni za uključivanje)'}`}
                                                        className={`w-9 h-9 rounded-xl border-2 font-black text-sm transition-all inline-flex items-center justify-center ${
                                                            checked
                                                                ? 'bg-emerald-600 border-emerald-400 text-white shadow-[0_0_12px_rgba(16,185,129,0.35)] hover:bg-emerald-500'
                                                                : 'bg-theme-panel border-theme-border text-theme-muted hover:border-red-400 hover:text-red-400'
                                                        }`}
                                                    >
                                                        {checked ? '✓' : '✕'}
                                                    </button>
                                                </td>
                                            );
                                        })}
                                        <td className="py-2.5 px-2 text-right whitespace-nowrap">
                                            <div className="inline-flex gap-1">
                                                <button type="button" onClick={() => postaviPresetZaKorisnika(r, 'SVE')} className="px-2 py-1 rounded-lg bg-emerald-900/20 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-600 hover:text-white text-[8px] font-black uppercase">Sve</button>
                                                <button type="button" onClick={() => postaviPresetZaKorisnika(r, 'SAMO_LICNE')} className="px-2 py-1 rounded-lg bg-blue-900/20 text-blue-400 border border-blue-500/30 hover:bg-blue-600 hover:text-white text-[8px] font-black uppercase">Lične</button>
                                                <button type="button" onClick={() => postaviPresetZaKorisnika(r, 'NISTA')} className="px-2 py-1 rounded-lg bg-red-900/20 text-red-400 border border-red-500/30 hover:bg-red-600 hover:text-white text-[8px] font-black uppercase">Ništa</button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}

function TabKategorijeBlagajne({ prikaziDialog, zatvoriDialog }) {
    const [kategorije, setKategorije] = useState([]);
    const [form, setForm] = useState({ tip: 'ULAZ', naziv: '' });

    useEffect(() => { load(); }, []);
    const load = async () => { const {data} = await supabase.from('blagajna_kategorije').select('*').order('tip'); setKategorije(data||[]); };

    const dodajKategoriju = async () => {
        if(!form.naziv.trim()) return toast.warning("Unesite naziv kategorije!");
        const { error } = await supabase.from('blagajna_kategorije').insert([{ ...form, naziv: form.naziv.trim() }]); 
        if (error) return toast.error(formatDbError(error, 'Kategorija blagajne'));
        toast.success("Kategorija blagajne dodana!");
        setForm({...form, naziv: ''}); load();
    };

    const obrisiKategoriju = (id, naziv) => {
        prikaziDialog({
            tip: 'upozorenje',
            naslov: 'Brisanje Kategorije Blagajne',
            poruka: `Da li ste sigurni da želite obrisati kategoriju "${naziv}"?`,
            confirmText: '🗑️ OBRIŠI',
            cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                const { error } = await supabase.from('blagajna_kategorije').delete().eq('id', id);
                zatvoriDialog();
                if (error) return toast.error(formatDbError(error, 'Brisanje kategorije blagajne'));
                toast.info(`Kategorija "${naziv}" obrisana.`);
                load();
            },
            onCancel: zatvoriDialog
        });
    };

    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-in fade-in max-w-5xl mx-auto">
            <div className="bg-theme-card backdrop-blur-[var(--glass-blur)] p-6 rounded-box border border-theme-border shadow-2xl space-y-6">
                <h3 className="text-emerald-400 font-black uppercase text-xs">🗂️ Dodaj Kategoriju (Blagajna)</h3>
                <div className="flex flex-col gap-4">
                    <select value={form.tip} onChange={e=>setForm({...form, tip:e.target.value})} className="p-4 bg-theme-panel rounded-xl text-theme-text font-black outline-none border border-theme-border cursor-pointer uppercase text-sm focus:border-emerald-500"><option value="ULAZ">📈 ULAZ (Prihodi)</option><option value="IZLAZ">📉 IZLAZ (Troškovi)</option></select>
                    <input value={form.naziv} onChange={e=>setForm({...form, naziv:e.target.value})} onKeyDown={e=>{if(e.key==='Enter') dodajKategoriju()}} placeholder="Npr. Kupovina alata..." className="w-full min-w-0 p-4 bg-theme-panel rounded-xl text-theme-text outline-none border border-theme-border text-sm font-bold focus:border-emerald-500" />
                    <button onClick={dodajKategoriju} className="w-full bg-emerald-600 py-4 rounded-xl text-white font-black hover:bg-emerald-500 shadow-lg uppercase text-xs">➕ Dodaj Kategoriju</button>
                </div>
            </div>
            
            <div className="grid grid-cols-1 gap-6">
                {['ULAZ', 'IZLAZ'].map(tip => (
                    <div key={tip} className="bg-theme-card p-6 rounded-box border border-theme-border shadow-xl">
                        <h4 className={`text-xs uppercase font-black mb-4 border-b border-theme-border pb-2 ${tip==='ULAZ'?'text-emerald-500':'text-red-500'}`}>Kategorije za {tip}</h4>
                        <div className="space-y-2 max-h-60 overflow-y-auto pr-2 custom-scrollbar">
                            {kategorije.filter(k=>k.tip===tip).map(k => (
                                <div key={k.id} className="flex justify-between items-center p-3 bg-theme-panel rounded-xl border border-theme-border hover:border-slate-500 transition-colors shadow-sm">
                                    <span className="text-xs text-theme-text font-bold uppercase">{k.naziv}</span>
                                    <button onClick={()=>obrisiKategoriju(k.id, k.naziv)} className="text-red-400 bg-red-900/20 px-3 py-1.5 rounded-lg font-black hover:text-white hover:bg-red-500 transition-all text-[10px] uppercase">✕ Obriši</button>
                                </div>
                            ))}
                            {kategorije.filter(k=>k.tip===tip).length === 0 && <p className="text-center text-xs text-slate-500 italic py-4">Nema kategorija.</p>}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

function TabBrending({ prikaziDialog, zatvoriDialog }) {
    const [logotipi, setLogotipi] = useState([]);
    const [form, setForm] = useState({ id: null, naziv: '', url_slike: '', lokacije_jsonb: [], full_width: false });
    const [isEditing, setIsEditing] = useState(false);
    const [fajlSlike, setFajlSlike] = useState(null);
    const [uploading, setUploading] = useState(false);

    const [firmaInfo, setFirmaInfo] = useState({ 
        adresa: '', telefon: '', email: '', 
        footer_tekst: '', footer_boja: '#64748b', footer_velicina: '12',
        app_name: 'SmartERP'
    });

    const [cloudPostavke, setCloudPostavke] = useState({
        folder_prorez: '', folder_dorada: '', folder_ukupno: '', folder_finansije: '', webhook_url: ''
    });

    const opcijeLokacija = ['Ikona u pregledniku (Favicon)', 'GLAVNI MENI / SIDEBAR (GORE LIJEVO)', 'Svi PDF Dokumenti', 'PDF Ponuda', 'PDF Radni Nalog', 'PDF Otpremnica', 'PDF Račun', 'PDF Blagajna'];

    useEffect(() => { load(); }, []);
    
    const load = async () => { 
        const { data } = await supabase.from('brending').select('*').order('naziv'); 
        setLogotipi(data || []); 
        
        const { data: fData } = await supabase.from('postavke_firme').select('*').eq('id', 1).maybeSingle();
        if (fData) {
            setFirmaInfo({
                adresa: fData.adresa || '', telefon: fData.telefon || '', email: fData.email || '', 
                footer_tekst: fData.footer_tekst || '', footer_boja: fData.footer_boja || '#64748b', footer_velicina: fData.footer_velicina || '12',
                app_name: fData.app_name || localStorage.getItem('saas_app_name') || 'SmartERP'
            });
        } else {
            setFirmaInfo(prev => ({...prev, app_name: localStorage.getItem('saas_app_name') || 'SmartERP'}));
        }

        const { data: cData } = await supabase.from('postavke_izvjestaja').select('*').eq('id', 1).maybeSingle();
        if (cData) setCloudPostavke(cData);
    };

    const spasiFirmuInfo = async () => {
        localStorage.setItem('saas_app_name', firmaInfo.app_name);
        window.dispatchEvent(new Event('saas_updated'));
        const { error } = await supabase.from('postavke_firme').upsert({ id: 1, app_name: firmaInfo.app_name, adresa: firmaInfo.adresa, telefon: firmaInfo.telefon, email: firmaInfo.email, footer_tekst: firmaInfo.footer_tekst, footer_boja: firmaInfo.footer_boja, footer_velicina: firmaInfo.footer_velicina });
        if (error) toast.error("Greška pri spašavanju baze: " + error.message);
        else toast.success("✅ Podaci o firmi i Naziv Aplikacije uspješno spašeni!");
    };

    const spasiCloudPostavke = async () => {
        const { error } = await supabase.from('postavke_izvjestaja').upsert({ id: 1, ...cloudPostavke });
        if (error) toast.error("Greška pri spašavanju cloud postavki: " + error.message);
        else toast.success("☁️ Cloud postavke za štampanje uspješno spašene!");
    };

    const toggleLokacija = (lok) => { setForm(prev => ({...prev, lokacije_jsonb: prev.lokacije_jsonb.includes(lok) ? prev.lokacije_jsonb.filter(l => l !== lok) : [...prev.lokacije_jsonb, lok] })); };
    const pokreniIzmjenu = (l) => { setForm({ id: l.id, naziv: l.naziv, url_slike: l.url_slike, lokacije_jsonb: l.lokacije_jsonb || [], full_width: l.full_width || false }); setFajlSlike(null); setIsEditing(true); window.scrollTo({ top: 0, behavior: 'smooth' }); };
    const ponisti = () => { setForm({ id: null, naziv: '', url_slike: '', lokacije_jsonb: [], full_width: false }); setFajlSlike(null); setIsEditing(false); };
    
    const uploadISnimi = async () => {
        if(!form.naziv) return toast.warning("Naziv logotipa je obavezan!");
        if(!form.url_slike && !fajlSlike) return toast.warning("Odaberite sliku sa računara ili unesite link!");
        setUploading(true);
        let finalUrl = form.url_slike;

        if (fajlSlike) {
            const fileExt = fajlSlike.name.split('.').pop();
            const fileName = `logo_${Date.now()}.${fileExt}`; 
            const { error: uploadError } = await supabase.storage.from('slike').upload(fileName, fajlSlike);
            if (uploadError) { setUploading(false); return toast.error("Greška pri uploadu: " + uploadError.message); }
            const { data: publicUrlData } = supabase.storage.from('slike').getPublicUrl(fileName);
            finalUrl = publicUrlData.publicUrl;
        }

        const payload = { naziv: form.naziv.trim(), url_slike: finalUrl, lokacije_jsonb: form.lokacije_jsonb, full_width: form.full_width };
        const { error: saveErr } = isEditing
            ? await supabase.from('brending').update(payload).eq('id', form.id)
            : await supabase.from('brending').insert([payload]);
        if (saveErr) {
            setUploading(false);
            return toast.error(formatDbError(saveErr, 'Brending'));
        }
        
        if (form.lokacije_jsonb.includes('GLAVNI MENI / SIDEBAR (GORE LIJEVO)')) {
            localStorage.setItem('saas_app_logo', finalUrl);
        } else {
            if (localStorage.getItem('saas_app_logo') === finalUrl) {
                localStorage.setItem('saas_app_logo', '');
            }
        }
        window.dispatchEvent(new Event('saas_updated'));

        setUploading(false); ponisti(); load();
        toast.success("✅ Brending uspješno snimljen!");
    };

    const obrisi = (id, naziv, slikaUrl, e) => { 
        e.stopPropagation(); 
        prikaziDialog({
            tip: 'upozorenje',
            naslov: 'Brisanje Logotipa',
            poruka: `Da li ste sigurni da želite trajno obrisati logo: ${naziv}?`,
            confirmText: '🗑️ OBRIŠI LOGO',
            cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                const { error } = await supabase.from('brending').delete().eq('id', id); 
                zatvoriDialog();
                if (error) return toast.error(formatDbError(error, 'Brisanje logotipa'));
                if (isEditing && form.id === id) ponisti();
                if (localStorage.getItem('saas_app_logo') === slikaUrl) {
                    localStorage.setItem('saas_app_logo', '');
                    window.dispatchEvent(new Event('saas_updated'));
                }
                toast.info(`Logo ${naziv} obrisan.`);
                load(); 
            },
            onCancel: zatvoriDialog
        });
    };

    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-in fade-in">
            <div className="space-y-6">
                <div className="bg-theme-card backdrop-blur-[var(--glass-blur)] p-6 rounded-box border border-blue-500/30 shadow-2xl space-y-6">
                    <div>
                        <h3 className="text-blue-500 font-black uppercase text-xs border-b border-theme-border pb-2 mb-4">🖥️ Naziv Aplikacije (Glavni Meni / Sidebar)</h3>
                        <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Tekst koji se prikazuje ako nema logotipa (Gore Lijevo)</label>
                        <input value={firmaInfo.app_name} onChange={e=>setFirmaInfo({...firmaInfo, app_name:e.target.value})} onKeyDown={e=>{if(e.key==='Enter') spasiFirmuInfo()}} className="w-full min-w-0 p-4 bg-theme-panel rounded-xl text-lg text-theme-text font-black outline-none border border-theme-border focus:border-blue-500 uppercase tracking-widest shadow-inner" placeholder="Npr. Pilana ERP..." />
                    </div>

                    <div className="pt-4 border-t border-theme-border">
                        <h3 className="text-blue-500 font-black uppercase text-xs border-b border-theme-border pb-2 mb-4">🏢 Podaci o firmi (Za PDF Izvještaje)</h3>
                        <div className="grid grid-cols-1 gap-4">
                            <div><label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Adresa Firme</label><input value={firmaInfo.adresa} onChange={e=>setFirmaInfo({...firmaInfo, adresa:e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-theme-border focus:border-blue-500" placeholder="Rijeka bb, 75328..." /></div>
                            <div className="grid grid-cols-2 gap-4">
                                <div><label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Telefon</label><input value={firmaInfo.telefon} onChange={e=>setFirmaInfo({...firmaInfo, telefon:e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-theme-border focus:border-blue-500" placeholder="+387 61..." /></div>
                                <div><label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Email</label><input value={firmaInfo.email} onChange={e=>setFirmaInfo({...firmaInfo, email:e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-theme-border focus:border-blue-500" placeholder="info@..." /></div>
                            </div>
                        </div>
                    </div>

                    <div className="mt-4 pt-4 border-t border-theme-border">
                        <h4 className="text-[10px] text-amber-500 font-black uppercase mb-3">📝 Prilagođeni tekst u dnu PDF-a (Footer)</h4>
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                            <div className="md:col-span-8">
                                <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Tekst (npr. Vaš partner za drvo...)</label>
                                <input value={firmaInfo.footer_tekst} onChange={e=>setFirmaInfo({...firmaInfo, footer_tekst:e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-theme-border focus:border-amber-500" placeholder="Unesite tekst u dnu PDF-a..." />
                            </div>
                            <div className="md:col-span-2">
                                <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Boja Teksta</label>
                                <div className="flex bg-theme-panel rounded-xl border border-theme-border p-1 items-center h-[42px]">
                                    <input type="color" value={firmaInfo.footer_boja} onChange={e=>setFirmaInfo({...firmaInfo, footer_boja:e.target.value})} className="w-full h-full cursor-pointer rounded bg-transparent border-none" />
                                </div>
                            </div>
                            <div className="md:col-span-2">
                                <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Veličina (px)</label>
                                <input type="number" value={firmaInfo.footer_velicina} onChange={e=>setFirmaInfo({...firmaInfo, footer_velicina:e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-theme-border focus:border-amber-500 text-center" placeholder="12" />
                            </div>
                        </div>
                        {firmaInfo.footer_tekst && (
                            <div className="mt-4 p-4 bg-theme-panel rounded-xl text-center border border-theme-border shadow-inner">
                                <span className="text-[8px] text-slate-500 uppercase block mb-2 font-black">Uživo pregled teksta:</span>
                                <span style={{ color: firmaInfo.footer_boja, fontSize: `${firmaInfo.footer_velicina}px` }}>{firmaInfo.footer_tekst}</span>
                            </div>
                        )}
                    </div>

                    <button onClick={spasiFirmuInfo} className="w-full py-4 bg-theme-accent text-white font-black rounded-xl text-xs uppercase shadow-[0_0_15px_rgba(59,130,246,0.3)] hover:opacity-80 transition-all mt-6 tracking-widest">💾 Spasi i Sinhronizuj Aplikaciju</button>
                </div>

                <div className="bg-theme-card backdrop-blur-[var(--glass-blur)] p-6 rounded-box border border-emerald-500/30 shadow-2xl space-y-6">
                    <div>
                        <h3 className="text-emerald-500 font-black uppercase text-xs border-b border-theme-border pb-2 mb-4">☁️ Cloud Print (Google Drive / Webhook)</h3>
                        <p className="text-[10px] text-slate-400 font-bold mb-4">Ovdje upiši tačne nazive foldera u koje želiš da se izvještaji spašavaju kada klikneš Print.</p>
                        
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                                <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Folder za Prorez</label>
                                <input type="text" value={cloudPostavke.folder_prorez} onChange={e => setCloudPostavke({...cloudPostavke, folder_prorez: e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-theme-border focus:border-emerald-500" placeholder="npr. Izvjestaji/Prorez" />
                            </div>
                            <div>
                                <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Folder za Doradu</label>
                                <input type="text" value={cloudPostavke.folder_dorada} onChange={e => setCloudPostavke({...cloudPostavke, folder_dorada: e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-theme-border focus:border-emerald-500" placeholder="npr. Izvjestaji/Dorada" />
                            </div>
                            <div>
                                <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Folder za Materijalno</label>
                                <input type="text" value={cloudPostavke.folder_ukupno} onChange={e => setCloudPostavke({...cloudPostavke, folder_ukupno: e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-theme-border focus:border-emerald-500" placeholder="npr. Izvjestaji/Materijal" />
                            </div>
                            <div>
                                <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">Folder za Finansije</label>
                                <input type="text" value={cloudPostavke.folder_finansije} onChange={e => setCloudPostavke({...cloudPostavke, folder_finansije: e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-theme-text outline-none border border-theme-border focus:border-emerald-500" placeholder="npr. Izvjestaji/Finansije" />
                            </div>
                        </div>

                        <div className="mt-4 pt-4 border-t border-theme-border">
                            <label className="text-[8px] text-amber-500 uppercase ml-2 block mb-1 font-black">Webhook URL (Ovdje se šalju fajlovi)</label>
                            <input type="text" value={cloudPostavke.webhook_url} onChange={e => setCloudPostavke({...cloudPostavke, webhook_url: e.target.value})} className="w-full min-w-0 p-3 bg-theme-panel rounded-xl text-xs text-amber-400 outline-none border border-theme-border focus:border-amber-500 font-mono shadow-inner" placeholder="https://hook.eu1.make.com/..." />
                        </div>
                    </div>
                    <button onClick={spasiCloudPostavke} className="w-full py-4 bg-emerald-600 hover:bg-emerald-500 text-white font-black rounded-xl text-xs uppercase shadow-lg transition-all tracking-widest">💾 Spasi Cloud Postavke</button>
                </div>
            </div>

            <div className="space-y-6">
                <div className={`p-6 rounded-box border shadow-2xl space-y-4 transition-all ${isEditing ? 'bg-amber-950/30 border-amber-500' : 'bg-theme-card backdrop-blur-[var(--glass-blur)] border-theme-border'}`}>
                    <div className="flex justify-between items-center mb-4">
                        <h3 className={`${isEditing ? 'text-amber-500' : 'text-blue-500'} font-black uppercase text-xs`}>
                            {isEditing ? `✏️ Uređivanje: ${form.naziv}` : `🎨 Dodaj Novi Logo / Memorandum`}
                        </h3>
                        {isEditing && <button onClick={ponisti} className="text-red-400 hover:text-white text-[10px] font-black uppercase bg-red-900/30 px-3 py-1.5 rounded-lg transition-all border border-red-500/30 shadow-sm">✕ Poništi</button>}
                    </div>
                    
                    <div className="grid grid-cols-1 gap-4">
                        <div>
                            <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">* Naziv Logotipa (npr. Glavni Logo)</label>
                            <input value={form.naziv} onChange={e=>setForm({...form, naziv:e.target.value})} className="w-full min-w-0 p-4 bg-theme-panel rounded-xl text-sm text-theme-text outline-none border border-theme-border focus:border-blue-500 font-bold shadow-inner" placeholder="Unesite naziv..." />
                        </div>
                        
                        <div className="bg-theme-panel p-4 rounded-2xl border border-theme-border shadow-inner">
                            <label className="text-[10px] text-theme-accent uppercase font-black mb-3 block">1. Odaberi sliku sa računara:</label>
                            <input type="file" accept="image/png, image/jpeg, image/webp, image/svg+xml, image/x-icon" onChange={e=>setFajlSlike(e.target.files[0])} className="w-full text-xs text-slate-400 file:mr-4 file:py-2.5 file:px-4 file:rounded-xl file:border-0 file:text-[10px] file:font-black file:uppercase file:bg-theme-accent file:text-white hover:file:opacity-80 cursor-pointer shadow-sm" />
                            
                            <div className="mt-4 border-t border-theme-border/50 pt-4">
                                <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1">...ILI unesi web link do slike (opciono)</label>
                                <input value={form.url_slike} onChange={e=>setForm({...form, url_slike:e.target.value})} placeholder="https://..." className="w-full min-w-0 p-3 bg-theme-card rounded-xl text-xs text-slate-400 font-mono outline-none border border-theme-border focus:border-blue-500" disabled={!!fajlSlike} />
                            </div>
                        </div>

                        <div className="pt-4 border-t border-theme-border mt-2">
                            <label className="text-[10px] text-slate-400 uppercase font-black mb-4 block">📍 2. Odaberi gdje se ovaj logo prikazuje:</label>
                            <div className="flex flex-wrap gap-2">
                                {opcijeLokacija.map(lok => {
                                    const aktivan = form.lokacije_jsonb.includes(lok);
                                    return (
                                        <button key={lok} onClick={() => toggleLokacija(lok)} className={`px-4 py-2.5 rounded-xl text-[9px] font-black uppercase transition-all border shadow-sm ${aktivan ? 'bg-emerald-600 border-emerald-400 text-white shadow-[0_0_15px_rgba(16,185,129,0.4)] scale-[1.02]' : 'bg-theme-panel border-theme-border text-slate-400 hover:border-slate-500 hover:text-slate-300'}`}>
                                            {aktivan ? '✓ ' : '+ '} {lok}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="bg-theme-panel p-4 rounded-xl border border-theme-border flex items-center justify-between mt-4 cursor-pointer hover:border-blue-500/50 transition-all shadow-inner" onClick={() => setForm({...form, full_width: !form.full_width})}>
                            <div>
                                <p className="text-theme-text font-black text-xs uppercase">Prikaz preko cijele širine (Baner)</p>
                                <p className="text-[9px] text-slate-500 mt-1">Ako je uključeno, PDF ga rasteže od ivice do ivice papira.</p>
                            </div>
                            <div className={`w-12 h-6 rounded-box p-1 transition-all ${form.full_width ? 'bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.5)]' : 'bg-slate-700'}`}>
                                <div className={`w-4 h-4 bg-white rounded-box transition-all shadow-sm ${form.full_width ? 'translate-x-6' : ''}`}></div>
                            </div>
                        </div>
                    </div>
                    
                    {(form.url_slike || fajlSlike) && (
                        <div className="mt-6 p-6 bg-theme-panel rounded-2xl border border-theme-border flex justify-center shadow-inner relative min-h-[120px] items-center">
                            <span className="absolute top-3 left-4 text-[8px] uppercase text-slate-500 font-black tracking-widest">Pregled Logotipa</span>
                            {fajlSlike ? (
                                <img src={URL.createObjectURL(fajlSlike)} alt="Preview" className="max-h-24 max-w-full object-contain drop-shadow-xl" />
                            ) : (
                                <img src={form.url_slike} alt="Preview" className="max-h-24 max-w-full object-contain drop-shadow-xl" />
                            )}
                        </div>
                    )}
                    
                    <button onClick={uploadISnimi} disabled={uploading} className={`w-full py-5 mt-6 text-white font-black rounded-2xl uppercase text-sm shadow-xl transition-all tracking-widest ${uploading ? 'bg-slate-600 cursor-not-allowed' : (isEditing ? 'bg-amber-600 hover:bg-amber-500' : 'bg-emerald-600 hover:bg-emerald-500')}`}>
                        {uploading ? '⏳ Šaljem na server...' : (isEditing ? '✅ Sačuvaj Izmjene' : '✅ Pohrani Novi Logo')}
                    </button>
                </div>

                <div className="bg-theme-card backdrop-blur-[var(--glass-blur)] p-6 rounded-box border border-theme-border shadow-xl">
                    <h3 className="text-slate-400 font-black uppercase text-[10px] mb-5 tracking-widest">Trenutni Logotipi u Sistemu (Klikni za izmjenu)</h3>
                    <div className="space-y-3 max-h-[500px] overflow-y-auto pr-2 custom-scrollbar">
                        {logotipi.length === 0 && <p className="text-center text-slate-500 text-xs py-8 font-bold border-2 border-dashed border-theme-border rounded-2xl">Još nema dodanih slika.</p>}
                        
                        {logotipi.map(l => (
                            <div key={l.id} onClick={() => pokreniIzmjenu(l)} className={`flex flex-col md:flex-row justify-between items-start md:items-center p-4 rounded-2xl cursor-pointer transition-all border shadow-sm ${isEditing && form.id === l.id ? 'bg-amber-900/20 border-amber-500/50' : 'bg-theme-panel border-theme-border hover:border-blue-500/50'}`}>
                                <div className="flex items-center gap-5 w-full md:w-auto">
                                    <div className="w-20 h-20 bg-theme-card rounded-xl flex items-center justify-center p-2 border border-theme-border shrink-0 shadow-inner">
                                        <img src={l.url_slike} className="max-h-full max-w-full object-contain drop-shadow-md" alt={l.naziv} />
                                    </div>
                                    <div className="flex-1">
                                        <p className="text-theme-text text-sm font-black uppercase">{l.naziv}</p>
                                        <div className="flex flex-wrap gap-1.5 mt-3">
                                            {l.full_width && <span className="text-[8px] bg-emerald-900/50 text-emerald-400 border border-emerald-500/50 px-2 py-1 rounded font-black uppercase shadow-sm">Baner Prikaz</span>}
                                            {(l.lokacije_jsonb || []).length === 0 && <span className="text-[8px] text-slate-500 italic font-bold">Nije dodijeljen nijednoj lokaciji</span>}
                                            {(l.lokacije_jsonb || []).map(lok => (
                                                <span key={lok} className="text-[8px] bg-blue-900/30 text-blue-400 border border-blue-500/30 px-2 py-1 rounded font-black uppercase shadow-sm">
                                                    {lok}
                                                </span>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                                <div className="mt-4 md:mt-0 flex gap-2 self-end md:self-auto ml-2">
                                    <button onClick={(e) => obrisi(l.id, l.naziv, l.url_slike, e)} className="text-red-400 font-black px-4 py-3 bg-red-900/20 hover:bg-red-600 hover:text-white rounded-xl transition-all border border-red-500/30 text-[10px] uppercase shadow-sm">✕ Obriši</button>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

        </div>
    );
}

export default function SettingsModule({ user, onExit, lockedTab }) {
    const [tab, setTab] = useState(() => {
        if (lockedTab) return lockedTab;
        if (typeof window !== 'undefined') {
            const pending = localStorage.getItem('erp_settings_open_tab');
            if (pending) {
                localStorage.removeItem('erp_settings_open_tab');
                return pending;
            }
        }
        return 'obavjestenja';
    });
    const [settingsSearch, setSettingsSearch] = useState('');
    const [activeGroup, setActiveGroup] = useState('SVE');
    const [dialog, setDialog] = useState({ isOpen: false });
    const prikaziDialog = (opcije) => setDialog({ isOpen: true, confirmText: 'POTVRDI', cancelText: 'ZATVORI', ...opcije });
    const zatvoriDialog = () => setDialog({ isOpen: false });

    useEffect(() => {
        const onJumpTab = (ev) => {
            if (ev?.detail?.tab && !lockedTab) {
                setTab(ev.detail.tab);
            }
        };
        window.addEventListener('otvori_podesavanja_tab', onJumpTab);
        return () => window.removeEventListener('otvori_podesavanja_tab', onJumpTab);
    }, [lockedTab]);

    const currentUser = useMemo(() => {
        if (user?.uloga || user?.username) return user;
        try {
            return JSON.parse(typeof window !== 'undefined' ? localStorage.getItem('smart_timber_user') || '{}' : '{}');
        } catch (e) {
            return {};
        }
    }, [user]);

    const isSuperadmin = currentUser?.uloga === 'superadmin';

    const sveKarticePodesavanja = useMemo(() => {
        const items = [
            {
                id: 'obavjestenja',
                grupa: 'SISTEM',
                ikona: '🔔',
                naziv: 'Obavještenja & Push',
                opis: 'Kada, koje, kome i kako stižu alarmi, zvuk i Push poruke',
                keywords: 'notifikacije obavjestenja push zvuk tiho vrijeme nocni mir mobitel laptop rabat alarmi telegram webhook',
            },
            {
                id: 'brending',
                grupa: 'SISTEM',
                ikona: '🎨',
                naziv: 'Firma, Izgled & Print',
                opis: 'Naziv aplikacije, podaci firme za PDF, logotipi i footer',
                keywords: 'brending logo pdf print memorandum naziv firme adresa telefon footer cloud',
            },
            {
                id: 'radnici',
                grupa: 'TIM',
                ikona: '👷',
                naziv: 'Radnici & Dozvole',
                opis: 'Korisnički nalozi, lozinke, satnice, QR kartice i pristup modulima',
                keywords: 'radnici korisnici lozinka password satnica godisnji qr kartica dozvole uloge',
            },
            ...(isSuperadmin
                ? [{
                    id: 'backup',
                    grupa: 'TIM',
                    ikona: '🛡️',
                    naziv: 'Backup & Oporavak',
                    opis: 'Dnevni backup, Live OneDrive/Google Drive i rezervna baza',
                    keywords: 'backup sigurnosna kopija restore oporavak onedrive google drive sql json failover',
                }]
                : []),
            {
                id: 'sumarije',
                grupa: 'POGON',
                ikona: '🌲',
                ikonaBg: 'emerald',
                naziv: 'Šumarije & Cjenovnik',
                opis: 'Šumarije, podružnice, vrste drveta, klase i cijene trupaca',
                keywords: 'sumarije podruznice vrste drveta klase trupci cjenovnik prevoz',
            },
            {
                id: 'prevoznici',
                grupa: 'POGON',
                ikona: '🚚',
                naziv: 'Prevoznici',
                opis: 'Evidencija prevoznika, kamiona i registarskih oznaka',
                keywords: 'prevoznici kamioni registracija transport vozaci',
            },
            {
                id: 'masine',
                grupa: 'POGON',
                ikona: '⚙️',
                naziv: 'Mašine & Kapaciteti',
                opis: 'Mašine u pilani i doradi, dnevni kapaciteti (m³) i troškovi',
                keywords: 'masine brenta viselisni susara kapacitet struja satnica',
            },
            {
                id: 'katalog',
                grupa: 'POGON',
                ikona: '📦',
                naziv: 'Katalog & BOM',
                opis: 'Šifarnik proizvoda, dimenzije, cijene i tehnološke faze obrade',
                keywords: 'katalog proizvodi artikli dimenzije cijene tehnologija bom faze',
            },
            {
                id: 'kupci',
                grupa: 'FINANSIJE',
                ikona: '🤝',
                naziv: 'Kupci & Rabati',
                opis: 'Kupci, PDV brojevi, adrese i automatska pravila rabata (0–100%)',
                keywords: 'kupci klijenti pdv adresa rabat popust kreditni limit',
            },
            {
                id: 'blagajna',
                grupa: 'FINANSIJE',
                ikona: '🗂️',
                naziv: 'Blagajna Kategorije',
                opis: 'Kategorije prihoda (ULAZ) i troškova (IZLAZ) u blagajni',
                keywords: 'blagajna kasa kategorije ulaz izlaz prihodi troskovi',
            },
        ];
        return items;
    }, [isSuperadmin]);

    const grupeMeta = [
        { id: 'SVE', naziv: 'Sve postavke', ikona: '🎛️' },
        { id: 'SISTEM', naziv: 'Sistem & Obavještenja', ikona: '🔔' },
        { id: 'TIM', naziv: 'Tim & Sigurnost', ikona: '👥' },
        { id: 'POGON', naziv: 'Pogon & Proizvodnja', ikona: '🌲' },
        { id: 'FINANSIJE', naziv: 'Komercijala & Finansije', ikona: '💼' },
    ];

    const filtriraneKartice = useMemo(() => {
        const q = settingsSearch.trim().toLowerCase();
        return sveKarticePodesavanja.filter((item) => {
            if (activeGroup !== 'SVE' && item.grupa !== activeGroup) return false;
            if (!q) return true;
            return (
                item.naziv.toLowerCase().includes(q) ||
                item.opis.toLowerCase().includes(q) ||
                item.keywords.toLowerCase().includes(q)
            );
        });
    }, [sveKarticePodesavanja, activeGroup, settingsSearch]);

    const aktivnaKarticaMeta = sveKarticePodesavanja.find((k) => k.id === tab) || sveKarticePodesavanja[0];

    return (
        <div className="p-3 sm:p-4 max-w-7xl mx-auto space-y-5">
            <PametniDialog {...dialog} />

            {/* GLAVNO ZAGLAVLJE PODEŠAVANJA SA PRETRAGOM I GRUPAMA */}
            <div className="bg-theme-card backdrop-blur-[var(--glass-blur)] p-4 sm:p-5 rounded-[2rem] border border-theme-border shadow-xl space-y-4">
                <div className="flex flex-col md:flex-row justify-between md:items-center gap-3">
                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            onClick={onExit}
                            className={`text-[10px] px-4 py-3 rounded-xl uppercase font-black transition-all shadow-md shrink-0 ${
                                lockedTab
                                    ? 'bg-red-600 text-white hover:bg-red-500'
                                    : 'bg-theme-panel text-theme-text border border-theme-border hover:bg-slate-700 hover:text-white'
                            }`}
                        >
                            {lockedTab ? '✕ ZATVORI I NASTAVI RAD' : '← Nazad u Meni'}
                        </button>
                        <div>
                            <h2 className={`${lockedTab ? 'text-amber-500' : 'text-theme-text'} font-black tracking-wider uppercase text-sm sm:text-base`}>
                                {lockedTab ? '⚡ BRZI UNOS PODATAKA' : '⚙️ Centar za Podešavanja Aplikacije'}
                            </h2>
                            {!lockedTab && (
                                <p className="text-[11px] text-theme-muted font-medium">
                                    Pregledno upravljanje obavještenjima, Push porukama, korisnicima, proizvodnjom i sigurnosnim kopijama
                                </p>
                            )}
                        </div>
                    </div>

                    {!lockedTab && (
                        <div className="w-full md:w-80">
                            <input
                                type="text"
                                data-testid="settings-global-search"
                                value={settingsSearch}
                                onChange={(e) => {
                                    setSettingsSearch(e.target.value);
                                    if (e.target.value.trim()) setActiveGroup('SVE');
                                }}
                                placeholder="🔍 Pretraži postavke (npr. push, rabat, kupci...)"
                                className="w-full p-3 rounded-xl bg-theme-panel border border-theme-border text-xs font-bold text-theme-text outline-none focus:border-theme-accent"
                            />
                        </div>
                    )}
                </div>

                {!lockedTab && (
                    <>
                        {/* FILTER KATEGORIJA */}
                        <div className="flex flex-wrap gap-1.5 border-t border-theme-border pt-3">
                            {grupeMeta.map((g) => (
                                <button
                                    key={g.id}
                                    type="button"
                                    onClick={() => setActiveGroup(g.id)}
                                    className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all border ${
                                        activeGroup === g.id
                                            ? 'bg-theme-accent/20 text-theme-accent border-theme-accent/50'
                                            : 'bg-theme-panel/60 text-theme-muted border-transparent hover:text-theme-text'
                                    }`}
                                >
                                    {g.ikona} {g.naziv}
                                </button>
                            ))}
                        </div>

                        {/* PREGLEDNE KARTICE SEKCIJA */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                            {filtriraneKartice.map((item) => {
                                const isSelected = tab === item.id;
                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        data-testid={`settings-tab-${item.id}`}
                                        onClick={() => setTab(item.id)}
                                        className={`p-3 rounded-2xl border text-left transition-all flex flex-col justify-between ${
                                            isSelected
                                                ? 'bg-theme-accent text-white border-blue-400 shadow-lg scale-[1.01]'
                                                : 'bg-theme-panel/80 text-theme-text border-theme-border hover:border-theme-accent/60 hover:bg-theme-panel'
                                        }`}
                                    >
                                        <div className="flex items-center gap-2">
                                            <span className="text-base">{item.ikona}</span>
                                            <span className="text-[11px] font-black uppercase leading-tight truncate">{item.naziv}</span>
                                        </div>
                                        <p className={`text-[9px] mt-1.5 line-clamp-2 leading-snug ${isSelected ? 'text-blue-100' : 'text-theme-muted'}`}>
                                            {item.opis}
                                        </p>
                                    </button>
                                );
                            })}
                        </div>
                    </>
                )}
            </div>

            {/* OZNAKA TRENUTNO OTVORENE SEKCIJE */}
            {!lockedTab && aktivnaKarticaMeta && (
                <div className="px-4 py-2.5 rounded-2xl bg-theme-card/70 border border-theme-border flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 text-xs">
                        <span className="text-lg">{aktivnaKarticaMeta.ikona}</span>
                        <div>
                            <span className="font-black uppercase text-theme-text">{aktivnaKarticaMeta.naziv}</span>
                            <span className="text-theme-muted ml-2 hidden sm:inline">— {aktivnaKarticaMeta.opis}</span>
                        </div>
                    </div>
                    {tab === 'radnici' && (
                        <button
                            type="button"
                            onClick={() => setTab('obavjestenja')}
                            className="px-3 py-1.5 rounded-xl bg-theme-accent/20 text-theme-accent border border-theme-accent/40 text-[10px] font-black uppercase hover:bg-theme-accent hover:text-white transition-all"
                        >
                            🔔 Otvori Detaljna Pravila Obavještenja & Push →
                        </button>
                    )}
                </div>
            )}

            {tab === 'obavjestenja' && <NotifikacijeSettingsTab currentUser={currentUser} />}
            {tab === 'sumarije' && <TabSumarije prikaziDialog={prikaziDialog} zatvoriDialog={zatvoriDialog} />}
            {tab === 'prevoznici' && <TabPrevoznici prikaziDialog={prikaziDialog} zatvoriDialog={zatvoriDialog} />}
            {tab === 'masine' && <TabMasine prikaziDialog={prikaziDialog} zatvoriDialog={zatvoriDialog} />}
            {tab === 'katalog' && <TabKatalog prikaziDialog={prikaziDialog} zatvoriDialog={zatvoriDialog} />}
            {tab === 'kupci' && <TabKupci prikaziDialog={prikaziDialog} zatvoriDialog={zatvoriDialog} />}
            {tab === 'radnici' && <TabRadnici prikaziDialog={prikaziDialog} zatvoriDialog={zatvoriDialog} currentUser={currentUser} />}
            {tab === 'blagajna' && <TabKategorijeBlagajne prikaziDialog={prikaziDialog} zatvoriDialog={zatvoriDialog} />}
            {tab === 'brending' && <TabBrending prikaziDialog={prikaziDialog} zatvoriDialog={zatvoriDialog} />}
            {tab === 'backup' && isSuperadmin && <BackupRecoveryTab prikaziDialog={prikaziDialog} zatvoriDialog={zatvoriDialog} currentUser={currentUser} />}
        </div>
    );
}