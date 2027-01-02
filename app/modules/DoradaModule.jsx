"use client";
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../utils/supabaseClient';
import MasterHeader from '../components/MasterHeader';
import MasterSearch, { normalizujZaPretragu } from '../components/MasterSearch';
import PametniDialog from '../components/PametniDialog';
import ScannerOverlay from '../components/ScannerOverlay';
import DimBox from '../components/DimBox';
import { printFaznaDeklaracijaPaketa, printDeklaracijaPaketa } from '../utils/printHelpers';
import { formatBrojBHS } from '../utils/dateHelpers';
import { daLiJeOffline, daLiJeMreznaGreska, dodajUOfflineRed } from '../utils/offlineQueue';
import { useSaaS } from '../utils/useSaaS';
import { toast } from 'sonner';

function formatirajJmLabel(jm) {
    const clean = String(jm || 'kom').toLowerCase().trim();
    if (clean === 'm3') return 'm³';
    if (clean === 'm2') return 'm²';
    if (clean === 'm1') return 'm1';
    return clean;
}

function formatirajBrojZaJm(val, jm) {
    const num = parseFloat(val || 0);
    if (isNaN(num)) return '0';
    const clean = String(jm || 'kom').toLowerCase().trim();
    if (clean === 'kom') return formatBrojBHS(num, Number.isInteger(num) ? 0 : 2, { minDecimale: 0 });
    if (clean === 'm3') return formatBrojBHS(num, 3, { minDecimale: 3 });
    return formatBrojBHS(num, 2, { minDecimale: 0 });
}

function izracunajMjereRedaPaketa(p) {
    const v = parseFloat(p?.debljina) || 0;
    const s = parseFloat(p?.sirina) || 0;
    const d = parseFloat(p?.duzina) || 0;
    const vol1 = (v > 0 && s > 0 && d > 0) ? (v / 100) * (s / 100) * (d / 100) : 0;
    const area1 = (s > 0 && d > 0) ? (s / 100) * (d / 100) : 0;
    const len1 = d > 0 ? (d / 100) : 0;

    const jm = String(p?.jm || 'kom').toLowerCase().trim();
    const ulaz = parseFloat(p?.kolicina_ulaz ?? p?.komada ?? 0) || 0;
    let m3 = parseFloat(p?.kolicina_final ?? p?.kolicina_m3 ?? 0) || 0;

    let kom = 0;
    if (jm === 'kom') {
        kom = ulaz;
        if (m3 <= 0 && vol1 > 0) m3 = kom * vol1;
    } else if (jm === 'm3') {
        if (m3 <= 0) m3 = ulaz;
        kom = vol1 > 0 ? (m3 / vol1) : 0;
    } else if (jm === 'm2') {
        if (m3 <= 0 && v > 0) m3 = ulaz * (v / 100);
        kom = area1 > 0 ? (ulaz / area1) : (vol1 > 0 ? m3 / vol1 : 0);
    } else if (jm === 'm1') {
        if (m3 <= 0 && v > 0 && s > 0) m3 = ulaz * (v / 100) * (s / 100);
        kom = len1 > 0 ? (ulaz / len1) : (vol1 > 0 ? m3 / vol1 : 0);
    } else {
        kom = ulaz;
    }

    const m2 = area1 > 0 ? kom * area1 : (v > 0 ? m3 / (v / 100) : 0);
    const m1 = len1 > 0 ? kom * len1 : 0;
    return { m3, kom, m2, m1, vol1, area1, len1, jm };
}

function pretvoriM3UJedinicu(m3Val, ciljnaJm, deb, sir, duz) {
    const m3 = parseFloat(m3Val || 0) || 0;
    const j = String(ciljnaJm || 'm3').toLowerCase().trim();
    if (j === 'm3') return m3;
    const v = parseFloat(deb) || 0;
    const s = parseFloat(sir) || 0;
    const d = parseFloat(duz) || 0;
    const vol1 = (v > 0 && s > 0 && d > 0) ? (v / 100) * (s / 100) * (d / 100) : 0;
    if (j === 'kom') return vol1 > 0 ? (m3 / vol1) : 0;
    if (j === 'm2') return v > 0 ? (m3 / (v / 100)) : 0;
    if (j === 'm1') return (v > 0 && s > 0) ? (m3 / ((v / 100) * (s / 100))) : 0;
    return m3;
}

function sumirajStavkePaketa(rows = []) {
    const poJm = {};
    let ukupnoM3 = 0;
    rows.forEach((r) => {
        const m3 = parseFloat(r?.kolicina_final ?? r?.kolicina_m3 ?? 0) || 0;
        ukupnoM3 += m3;
        const jmKey = String(r?.jm || 'kom').toLowerCase().trim() || 'kom';
        const ulaz = jmKey === 'm3' && m3 > 0
            ? m3
            : (parseFloat(r?.kolicina_ulaz ?? r?.komada ?? 0) || 0);
        if (ulaz > 0) {
            poJm[jmKey] = (poJm[jmKey] || 0) + ulaz;
        }
    });
    const order = ['kom', 'm2', 'm1', 'm3'];
    const jmGrupe = Object.keys(poJm)
        .sort((a, b) => (order.indexOf(a) === -1 ? 99 : order.indexOf(a)) - (order.indexOf(b) === -1 ? 99 : order.indexOf(b)))
        .map((k) => ({
            jm: k,
            label: formatirajJmLabel(k),
            vrijednost: poJm[k],
            tekst: `${formatirajBrojZaJm(poJm[k], k)} ${formatirajJmLabel(k)}`,
        }));

    return {
        ukupnoM3,
        brojStavki: rows.length,
        jmGrupe,
        unesenoTekst: jmGrupe.length > 0 ? jmGrupe.map((g) => g.tekst).join(' + ') : null,
    };
}

function SaaS_DnevnikMasine({ modul, header, user, saas, updatePolje, toggleVelicina, spremiDimenzije, handleDragStart, handleDragEnter, handleDrop, prikaziDialog, zatvoriDialog }) {
    const [logovi, setLogovi] = useState([]);
    const t = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const [form, setForm] = useState({ vrijeme_od: t, vrijeme_do: '', zastoj_min: '', napomena: '' });

    useEffect(() => { loadLogove(); }, [header]);
    const loadLogove = async () => {
        if(!header || !header.datum || !header.masina) return;
        const { data } = await supabase.from('dnevnik_masine').select('*').eq('datum', header.datum).eq('masina', header.masina).eq('modul', modul).order('vrijeme_od', { ascending: false });
        if (data) setLogovi(data);
    };
    const snimiZastojIliRad = async () => {
        if (!header?.masina) return toast.warning("Prvo odaberite mašinu u zaglavlju!");
        if (!form.vrijeme_od) return toast.warning("Vrijeme početka je obavezno!");
        const siroviZastoj = String(form.zastoj_min ?? '').trim();
        const zastojNum = siroviZastoj === '' ? 0 : Number(siroviZastoj);
        if (isNaN(zastojNum) || !isFinite(zastojNum) || zastojNum < 0 || zastojNum > 1440 || /[eE]/.test(siroviZastoj)) {
            return toast.error("Zastoj mora biti ispravan broj minuta između 0 i 1440 (negativne i nerealne vrijednosti nisu dozvoljene)!");
        }
        if (form.vrijeme_do && form.vrijeme_do < form.vrijeme_od) {
            return toast.error("Vrijeme završetka ne može biti prije vremena početka!");
        }
        const payload = {
            datum: header.datum, masina: header.masina, modul: modul,
            vrijeme_od: form.vrijeme_od, vrijeme_do: form.vrijeme_do || null,
            zastoj_min: Math.round(zastojNum), napomena: form.napomena, snimio: user?.ime_prezime || 'Nepoznat'
        };
        const { error } = await supabase.from('dnevnik_masine').insert([payload]);
        if (error) return toast.error("Greška: " + error.message);
        toast.success("Zapis o radu/zastoju uspješno dodan!");
        setForm({ vrijeme_od: new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }), vrijeme_do: '', zastoj_min: '', napomena: '' });
        loadLogove();
    };

    const obrisiLog = (id) => {
        prikaziDialog({
            tip: 'upozorenje',
            naslov: 'Brisanje zapisa zastoja',
            poruka: 'Da li ste sigurni da želite obrisati ovaj zapis iz dnevnika mašine?',
            confirmText: '🗑️ OBRIŠI',
            cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                await supabase.from('dnevnik_masine').delete().eq('id', id);
                loadLogove();
                zatvoriDialog();
                toast.info("Zapis obrisan iz dnevnika.");
            },
            onCancel: zatvoriDialog
        });
    };

    const siroviZastojLive = String(form.zastoj_min ?? '').trim();
    const zastojNumLive = siroviZastojLive === '' ? 0 : Number(siroviZastojLive);
    const zastojNeispravan = siroviZastojLive !== '' && (isNaN(zastojNumLive) || !isFinite(zastojNumLive) || zastojNumLive < 0 || zastojNumLive > 1440 || /[eE]/.test(siroviZastojLive));
    const vrijemeNeispravno = Boolean(form.vrijeme_do && form.vrijeme_od && form.vrijeme_do < form.vrijeme_od);

    const renderDnevnikPolje = (polje) => {
        if (polje.id === 'pocetak') return <input type="time" value={form.vrijeme_od} onChange={e => setForm({...form, vrijeme_od: e.target.value})} className="w-full h-full min-h-[45px] p-3 bg-theme-panel rounded-xl text-xs text-theme-text border border-theme-border outline-none focus:border-amber-500" />;
        if (polje.id === 'kraj') return <input type="time" value={form.vrijeme_do} onChange={e => setForm({...form, vrijeme_do: e.target.value})} className={`w-full h-full min-h-[45px] p-3 bg-theme-panel rounded-xl text-xs text-theme-text border outline-none ${vrijemeNeispravno ? 'border-red-500 ring-2 ring-red-500/40' : 'border-theme-border focus:border-amber-500'}`} />;
        if (polje.id === 'zastoj') return (
            <div className="w-full flex flex-col">
                <input type="number" min="0" max="1440" value={form.zastoj_min} onChange={e => setForm({...form, zastoj_min: e.target.value})} placeholder="0" className={`w-full h-full min-h-[45px] p-3 rounded-xl text-xs font-black border outline-none text-center ${zastojNeispravan ? 'bg-red-950/60 text-red-300 border-red-500 ring-2 ring-red-500/50' : 'bg-red-900/20 text-red-400 border-red-500/50'}`} />
                {zastojNeispravan && <span className="text-[9px] text-red-400 font-black mt-1 text-center">⚠️ 0–1440 min!</span>}
            </div>
        );
        if (polje.id === 'napomena') return <input type="text" value={form.napomena} onChange={e => setForm({...form, napomena: e.target.value})} placeholder="Održavanje, kvar..." className="w-full h-full min-h-[45px] p-3 bg-theme-panel rounded-xl text-xs text-theme-text border border-theme-border outline-none focus:border-amber-500" />;
        return null;
    };

    return (
        <div className={`bg-theme-card backdrop-blur-[var(--glass-blur)] p-6 rounded-[2.5rem] border shadow-2xl space-y-4 mt-6 transition-all ${saas.isEditMode ? 'ring-2 ring-amber-500 border-amber-500/50' : 'border-theme-border'}`} style={{ backgroundColor: saas.ui.boja_kartice || undefined }}>
            <h3 className="text-amber-500 font-black uppercase text-xs">⚙️ EVIDENCIJA RADA I ZASTOJA MAŠINE</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 bg-theme-panel p-4 rounded-2xl border border-theme-accent/40 items-start shadow-inner">
                {(saas.ui.polja_dnevnik || []).map((polje, index) => {
                    const responsiveSpan = polje.span === 'col-span-4' ? 'col-span-1 sm:col-span-2 md:col-span-4' : (polje.span === 'col-span-2' ? 'col-span-1 sm:col-span-2 md:col-span-2' : 'col-span-1');
                    return (
                        <div 
                            key={polje.id} 
                            className={`relative flex flex-col ${responsiveSpan} w-full transition-all ${saas.isEditMode ? 'border-2 border-dashed border-amber-500 p-2 rounded-xl bg-black/20 resize overflow-auto' : ''}`} 
                            style={{ maxWidth: '100%', ...(saas.isEditMode ? { minWidth: '100px', minHeight: '80px', width: polje.customWidth || undefined, height: polje.customHeight || undefined } : {}) }}
                            draggable={saas.isEditMode} 
                            onDragStart={(e) => handleDragStart(e, index, 'polja_dnevnik')} 
                            onDragEnter={(e) => handleDragEnter(e, index)} 
                            onDragEnd={() => handleDrop('polja_dnevnik')} 
                            onDragOver={(e) => e.preventDefault()}
                            onMouseUp={(e) => spremiDimenzije(e, index, 'polja_dnevnik')}
                        >
                            {saas.isEditMode && (
                                <div className="flex justify-between items-center mb-2 shrink-0">
                                    <span className="text-[9px] text-amber-500 uppercase font-black cursor-move">☰</span>
                                    <button onClick={() => toggleVelicina(index, 'polja_dnevnik')} className="text-[8px] text-amber-500 font-black bg-amber-500/20 px-2 py-1 rounded">ŠIRINA: {polje.span==='col-span-4'?'100%':polje.span==='col-span-2'?'50%':'25%'}</button>
                                </div>
                            )}
                            {saas.isEditMode ? (
                                <input value={polje.label} onChange={(e) => updatePolje(index, 'label', e.target.value, 'polja_dnevnik')} className="w-full bg-theme-card text-amber-400 p-1 mb-1 rounded border border-amber-500/50 text-[8px] uppercase font-black text-center shrink-0" placeholder="Ostavite prazno za bez naslova" />
                            ) : (
                                polje.label && <label className="text-[8px] text-slate-500 uppercase ml-2 block mb-1 shrink-0">{polje.label}</label>
                            )}
                            <div className={`flex-1 w-full ${saas.isEditMode ? 'opacity-50 pointer-events-none' : ''}`}>{renderDnevnikPolje(polje)}</div>
                        </div>
                    );
                })}
                <button disabled={zastojNeispravan || vrijemeNeispravno} onClick={snimiZastojIliRad} className={`w-full py-3.5 bg-amber-600 text-white font-black rounded-xl text-[10px] uppercase shadow-lg hover:bg-amber-500 disabled:opacity-40 disabled:cursor-not-allowed ${saas.isEditMode ? 'opacity-50 pointer-events-none col-span-1 sm:col-span-2 md:col-span-4' : 'col-span-1 sm:col-span-2 md:col-span-4 mt-2'}`}>➕ Dodaj Zapis u Dnevnik</button>
            </div>
            
            <div className="space-y-2 mt-4 max-h-40 overflow-y-auto pr-2 custom-scrollbar">
                {logovi.length === 0 && <p className="text-center text-slate-500 text-[10px] uppercase">Nema unesenih zastoja za danas.</p>}
                {logovi.map(l => (
                    <div key={l.id} className="flex flex-col sm:flex-row justify-between sm:items-center p-3 bg-theme-panel border border-theme-border rounded-xl gap-2">
                        <div>
                            <p className="text-[10px] text-slate-400 font-black"><span className="text-emerald-400">{l.vrijeme_od}</span> - {l.vrijeme_do ? <span className="text-amber-400">{l.vrijeme_do}</span> : <span className="text-slate-500">...</span>}</p>
                            <p className="text-theme-text text-xs font-bold mt-1">{l.napomena || 'Nema napomene'}</p>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-4 w-full sm:w-auto">
                            {l.zastoj_min > 0 && <span className="text-red-400 text-xs font-black bg-red-900/30 px-2 py-1 rounded border border-red-500/30">Zastoj: {l.zastoj_min} min</span>}
                            <button onClick={() => obrisiLog(l.id)} className="text-red-500 font-black hover:bg-slate-700 p-2 rounded shrink-0 border border-red-500/30 sm:border-none">✕ Obriši</button>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

export default function DoradaModule({ user, header, setHeader, onExit }) {
    
    useEffect(() => {
        const postaviMasinu = async () => {
            const { data } = await supabase.from('masine').select('naziv').ilike('dozvoljeni_moduli', '%Dorada%');
            const dozvoljene = data ? data.map(m => m.naziv) : [];
            const zadnja = localStorage.getItem('zadnja_masina_dorada');

            if (!header?.masina || !dozvoljene.includes(header.masina)) {
                const nova = (zadnja && dozvoljene.includes(zadnja)) ? zadnja : (dozvoljene[0] || 'VIŠELISNI CIRKULAR');
                setHeader(prev => ({ ...prev, masina: nova }));
                localStorage.setItem('zadnja_masina_dorada', nova);
            } else if (header.masina && dozvoljene.includes(header.masina)) {
                localStorage.setItem('zadnja_masina_dorada', header.masina);
            }
        };
        postaviMasinu();
    }, [header?.masina]);

    const saas = useSaaS('dorada_modul', {
        boja_kartice: '#1e293b',
        boja_slova: '#ffffff',
        velicina_naslova: '16',
        boja_teksta_ulaz: 'text-red-500',
        boja_teksta_izlaz: 'text-emerald-500',
        naslov_ulaz: 'SKENIRAJ ULAZNI PAKET (SIROVINA - Dimenzije u cm)',
        naslov_izlaz: 'QR IZLAZNOG PAKETA (GOTOVO - Dimenzije u cm)',
        polja_radnici: [
            { id: 'operater', label: '👨‍🔧 ODGOVORNI RADNIK (ZA MAŠINOM)', span: 'col-span-1' },
            { id: 'viljuskarista', label: '🚜 VILJUŠKARISTA', span: 'col-span-1' }
        ],
        polja_dnevnik: [
            { id: 'pocetak', label: 'POČETAK (SATI)', span: 'col-span-1' },
            { id: 'kraj', label: 'ZAVRŠETAK (SATI)', span: 'col-span-1' },
            { id: 'zastoj', label: 'ZASTOJ (MINUTA)', span: 'col-span-1' },
            { id: 'napomena', label: 'NAPOMENA / RAZLOG', span: 'col-span-4' }
        ]
    });
    const dragItem = useRef(null);
    const dragOverItem = useRef(null);

    const handleDragStart = (e, index, lista) => { dragItem.current = { index, lista }; };
    const handleDragEnter = (e, index) => { dragOverItem.current = index; };
    const handleDrop = (listaIme) => {
        if(!dragItem.current || dragOverItem.current === null || dragItem.current.lista !== listaIme) return;
        const aktuelnaLista = saas.ui[listaIme]?.length > 0 ? saas.ui[listaIme] : saas.defaultConfig[listaIme];
        const novaLista = [...aktuelnaLista];
        const premjesteniItem = novaLista[dragItem.current.index];
        novaLista.splice(dragItem.current.index, 1);
        novaLista.splice(dragOverItem.current, 0, premjesteniItem);
        dragItem.current = null; dragOverItem.current = null;
        saas.setUi({...saas.ui, [listaIme]: novaLista});
    };
    const updatePolje = (index, key, val, listaIme) => {
        const aktuelnaLista = saas.ui[listaIme]?.length > 0 ? saas.ui[listaIme] : saas.defaultConfig[listaIme];
        const novaLista = [...aktuelnaLista];
        novaLista[index][key] = val;
        saas.setUi({...saas.ui, [listaIme]: novaLista});
    };
    const toggleVelicinaPolja = (index, listaIme) => {
        const aktuelnaLista = saas.ui[listaIme]?.length > 0 ? saas.ui[listaIme] : saas.defaultConfig[listaIme];
        const novaLista = [...aktuelnaLista];
        const trenutno = novaLista[index].span;
        novaLista[index].span = trenutno === 'col-span-1' ? 'col-span-2' : (trenutno === 'col-span-2' ? 'col-span-4' : 'col-span-1');
        saas.setUi({...saas.ui, [listaIme]: novaLista});
    };
    const spremiDimenzije = (e, index, listaIme) => {
        if (!saas.isEditMode) return;
        const w = e.currentTarget.style.width;
        const h = e.currentTarget.style.height;
        if (w || h) {
            const aktuelnaLista = saas.ui[listaIme]?.length > 0 ? saas.ui[listaIme] : saas.defaultConfig[listaIme];
            const novaLista = [...aktuelnaLista];
            if (w) novaLista[index].customWidth = w;
            if (h) novaLista[index].customHeight = h;
            saas.setUi({...saas.ui, [listaIme]: novaLista});
        }
    };

    const [ulazScan, setUlazScan] = useState('');
    const [ulazDropdownOpen, setUlazDropdownOpen] = useState(false);
    const [ulazHighlightIdx, setUlazHighlightIdx] = useState(0);
    const [sviNeisporuceniPaketi, setSviNeisporuceniPaketi] = useState([]);
    const [ucitavamUlazPakete, setUcitavamUlazPakete] = useState(false);
    const ulazSearchRef = useRef(null);
    const [izlazScan, setIzlazScan] = useState('');
    const [radniNalog, setRadniNalog] = useState('');
    const [nalogPretraga, setNalogPretraga] = useState('');
    const [zapocetiNaloziIds, setZapocetiNaloziIds] = useState([]);
    const [izbaceniNaloziIds, setIzbaceniNaloziIds] = useState([]);
    const [prikaziSvePaketeOverride, setPrikaziSvePaketeOverride] = useState(false);
    const [tipNaloga, setTipNaloga] = useState('');
    const [rnStavke, setRnStavke] = useState([]);
    
    const [katalog, setKatalog] = useState([]);
    const [aktivniNalozi, setAktivniNalozi] = useState([]);
    const [activeUlazIds, setActiveUlazIds] = useState([]);
    const [ulazneStavke, setUlazneStavke] = useState([]); 
    const [predlozeniPaketi, setPredlozeniPaketi] = useState([]);
    
    const [razduziZapis, setRazduziZapis] = useState(null);
    const [razduziMod, setRazduziMod] = useState('potroseno'); 
    const [razduziKol, setRazduziKol] = useState('');
    const [razduziJm, setRazduziJm] = useState('kom'); 
    const [potrosenoUlazM3Map, setPotrosenoUlazM3Map] = useState(() => {
        if (typeof window !== 'undefined') {
            try { return JSON.parse(localStorage.getItem('dorada_potroseno_map') || '{}'); } catch (e) {}
        }
        return {};
    });
    const [activeIzlazIds, setActiveIzlazIds] = useState([]);
    const [selectedIzlazId, setSelectedIzlazId] = useState('');
    const [izlazPackageItems, setIzlazPackageItems] = useState([]);
    
    const [aktivniPaketiInfo, setAktivniPaketiInfo] = useState([]);

    const [activeEditItem, setActiveEditItem] = useState(null);
    const [updateMode, setUpdateMode] = useState('dodaj');
    const [doradaModalOpen, setDoradaModalOpen] = useState(false);
    const [paketRezim, setPaketRezim] = useState('RN'); // 'RN' | 'SLOBODNO'
    const [rucnoSlobodanPaket, setRucnoSlobodanPaket] = useState(false);
    const [prikaziStavkeUDoradi, setPrikaziStavkeUDoradi] = useState(false);
    const [zadnjaDoradaAkcija, setZadnjaDoradaAkcija] = useState(null);
    const [form, setForm] = useState({ naziv: '', debljina: '', sirina: '', duzina: '', kolicina_ulaz: '', jm: 'kom', rn_jm: 'm3', rn_stavka_id: null, naruceno: 0, napravljeno: 0 });
    const [isScanning, setIsScanning] = useState(false);
    const [scanTarget, setScanTarget] = useState('');

    const radniNalogRef = useRef(radniNalog);
    useEffect(() => { radniNalogRef.current = radniNalog; }, [radniNalog]);
    const katalogRef = useRef(katalog);
    useEffect(() => { katalogRef.current = katalog; }, [katalog]);

    const getZapocetiRnStorageKey = (masina) => `dorada_zapoceti_rn_${String(masina || 'DEFAULT').toUpperCase().trim()}`;
    const getIzbaceniRnStorageKey = (masina) => `dorada_izbaceni_rn_${String(masina || 'DEFAULT').toUpperCase().trim()}`;

    useEffect(() => {
        if (!header?.masina || typeof window === 'undefined') return;
        try {
            const saved = JSON.parse(localStorage.getItem(getZapocetiRnStorageKey(header.masina)) || '[]');
            const dismissed = JSON.parse(localStorage.getItem(getIzbaceniRnStorageKey(header.masina)) || '[]');
            setZapocetiNaloziIds(Array.isArray(saved) ? saved.filter(Boolean) : []);
            setIzbaceniNaloziIds(Array.isArray(dismissed) ? dismissed.filter(Boolean) : []);
        } catch {
            setZapocetiNaloziIds([]);
            setIzbaceniNaloziIds([]);
        }
    }, [header?.masina]);

    const dodajUZapoceteNaloge = (rnId) => {
        const cleanId = String(rnId || '').toUpperCase().trim();
        if (!cleanId || cleanId === 'SLOBODNA_ROBA') return;
        setZapocetiNaloziIds(prev => {
            const next = prev.includes(cleanId) ? prev : [...prev, cleanId];
            if (typeof window !== 'undefined' && header?.masina) {
                localStorage.setItem(getZapocetiRnStorageKey(header.masina), JSON.stringify(next));
            }
            return next;
        });
        setIzbaceniNaloziIds(prev => {
            if (!prev.includes(cleanId)) return prev;
            const next = prev.filter(x => x !== cleanId);
            if (typeof window !== 'undefined' && header?.masina) {
                localStorage.setItem(getIzbaceniRnStorageKey(header.masina), JSON.stringify(next));
            }
            return next;
        });
    };

    const izbaciIzZapocetihNaloga = (rnId, e) => {
        if (e) e.stopPropagation();
        const cleanId = String(rnId || '').toUpperCase().trim();
        if (!cleanId) return;
        const nextZapoceti = zapocetiNaloziIds.filter(x => x !== cleanId);
        const nextIzbaceni = izbaceniNaloziIds.includes(cleanId) ? izbaceniNaloziIds : [...izbaceniNaloziIds, cleanId];
        setZapocetiNaloziIds(nextZapoceti);
        setIzbaceniNaloziIds(nextIzbaceni);
        if (typeof window !== 'undefined' && header?.masina) {
            localStorage.setItem(getZapocetiRnStorageKey(header.masina), JSON.stringify(nextZapoceti));
            localStorage.setItem(getIzbaceniRnStorageKey(header.masina), JSON.stringify(nextIzbaceni));
        }
        if (String(radniNalog || '').toUpperCase() === cleanId) {
            setRadniNalog('');
            setTipNaloga('');
            setRnStavke([]);
            setPredlozeniPaketi([]);
        }
    };

    const [dostupneOznake, setDostupneOznake] = useState([]); 
    const [odabraneOznake, setOdabraneOznake] = useState([]);
    const izlazTimerRef = useRef(null);
    const ulazTimerRef = useRef(null);

    const [dialog, setDialog] = useState({ isOpen: false });
    const prikaziDialog = (opcije) => setDialog({ isOpen: true, confirmText: 'POTVRDI', cancelText: 'ZATVORI', ...opcije });
    const zatvoriDialog = () => setDialog({ isOpen: false });

    const [operater, setOperater] = useState('');
    const [viljuskarista, setViljuskarista] = useState('');
    const [radniciList, setRadniciList] = useState([]);

    const dimRefs = {
        debljina: useRef(null),
        sirina: useRef(null),
        duzina: useRef(null),
        kolicina: useRef(null)
    };

    const handleDimEnter = (e, nextRef) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            nextRef?.current?.focus();
        }
    };

    const handleOperaterChange = async (novoIme) => {
        if (header?.masina) {
            await supabase.from('aktivni_radnici').update({ vrijeme_odjave: new Date().toISOString() }).eq('masina_naziv', header.masina).eq('uloga', 'operater_dorada').is('vrijeme_odjave', null);
            if (novoIme) await supabase.from('aktivni_radnici').insert([{ radnik_ime: novoIme, masina_naziv: header.masina, vrijeme_prijave: new Date().toISOString(), uloga: 'operater_dorada' }]);
            window.dispatchEvent(new Event('radnici_updated'));
        }
        setOperater(novoIme); localStorage.setItem('dorada_operater', novoIme);
    };
    const handleViljuskaristaChange = async (novoIme) => {
        if (header?.masina) {
            await supabase.from('aktivni_radnici').update({ vrijeme_odjave: new Date().toISOString() }).eq('masina_naziv', header.masina).eq('uloga', 'viljuskarista_dorada').is('vrijeme_odjave', null);
            if (novoIme) await supabase.from('aktivni_radnici').insert([{ radnik_ime: novoIme, masina_naziv: header.masina, vrijeme_prijave: new Date().toISOString(), uloga: 'viljuskarista_dorada' }]);
            window.dispatchEvent(new Event('radnici_updated'));
        }
        setViljuskarista(novoIme); localStorage.setItem('dorada_viljuskarista', novoIme);
    };

    useEffect(() => {
        supabase.from('radnici').select('ime_prezime').then(({data}) => setRadniciList(data ? data.map(r=>({naziv: r.ime_prezime})) : []));
        supabase.from('katalog_proizvoda').select('*').then(({data}) => setKatalog(data || []));
        supabase.from('radni_nalozi').select('id, kupac_naziv, status, tip_naloga, stavke_jsonb, tehnologija_jsonb').neq('status', 'ZAVRŠENO').then(({data}) => setAktivniNalozi(data || []));
        ucitajSveZapoocetePakete();
    }, [header?.masina]);

    const ucitajSveZapoocetePakete = async () => {
        if (!header?.masina) { setActiveIzlazIds([]); setAktivniPaketiInfo([]); return; }
        
        const { data: openRows, error } = await supabase.from('paketi')
            .select('paket_id')
            .is('closed_at', null)
            .eq('masina', header.masina);

        if (error) {
            console.error("Greška pri povlačenju paketa dorade:", error);
            return;
        }

        const jedinstveniIds = [...new Set((openRows || []).map(p => p.paket_id).filter(Boolean))];
        if (jedinstveniIds.length > 0) {
            setActiveIzlazIds(jedinstveniIds);
            const { data: allRows } = await supabase.from('paketi')
                .select('id, paket_id, debljina, sirina, duzina, naziv_proizvoda, kolicina_ulaz, jm, kolicina_final, kolicina_m3, broj_veze, rn_id, stavka_id, planirano_m3, oznake, created_at')
                .in('paket_id', jedinstveniIds)
                .order('created_at', { ascending: false });

            const rnIds = [...new Set((allRows || [])
                .map(r => r.rn_id || (r.broj_veze && r.broj_veze !== 'SLOBODNA_ROBA' ? r.broj_veze : null))
                .filter(Boolean))];

            let rnMapa = {};
            let sviPaketiZaRn = [];
            if (rnIds.length > 0) {
                const [rnRes, pkRnRes] = await Promise.all([
                    supabase.from('radni_nalozi').select('id, kupac_naziv, tip_naloga, stavke_jsonb, tehnologija_jsonb').in('id', rnIds),
                    supabase.from('paketi').select('paket_id, broj_veze, rn_id, stavka_id, naziv_proizvoda, debljina, sirina, duzina, kolicina_ulaz, jm, kolicina_final, masina').in('broj_veze', rnIds),
                ]);
                (rnRes.data || []).forEach(n => { rnMapa[n.id] = n; });
                sviPaketiZaRn = pkRnRes.data || [];
            }

            const byId = {};
            (allRows || []).forEach((curr) => {
                if (!byId[curr.paket_id]) byId[curr.paket_id] = [];
                byId[curr.paket_id].push(curr);
            });

            const list = Object.entries(byId).map(([pid, rows]) => {
                const first = rows[0] || {};
                const zbir = sumirajStavkePaketa(rows);
                const rnId = first.rn_id || (first.broj_veze && first.broj_veze !== 'SLOBODNA_ROBA' ? first.broj_veze : '');
                const nalog = rnId ? rnMapa[rnId] : null;

                let normaInfo = null;
                if (nalog && Array.isArray(nalog.stavke_jsonb)) {
                    const isFazni = nalog.tip_naloga === 'FAZNI';
                    const st = first.stavka_id
                        ? nalog.stavke_jsonb.find(s => s.id === first.stavka_id)
                        : nalog.stavke_jsonb.find(s => s.naziv === first.naziv_proizvoda);

                    if (st) {
                        const faza = isFazni
                            ? (nalog.tehnologija_jsonb?.[st.id] || []).find(f => f.masina?.toUpperCase() === header.masina?.toUpperCase())
                            : null;

                        const deb = parseFloat(first.debljina) || 0;
                        const sir = parseFloat(first.sirina) || 0;
                        const duz = parseFloat(first.duzina) || 0;
                        const vol1 = (deb > 0 && sir > 0 && duz > 0) ? (deb / 100) * (sir / 100) * (duz / 100) : 0;

                        let prikazJm = String(faza ? (faza.jm || 'kom') : (st.jm_unos || st.jm_obracun || 'm3')).toLowerCase();
                        let narucenoPrikaz = parseFloat(faza ? faza.kolicina : (st.kolicina_unos ?? st.kolicina_obracun ?? 0)) || 0;
                        let narucenoM3 = 0;

                        if (faza) {
                            const fJm = String(faza.jm || 'kom').toLowerCase();
                            const fKol = parseFloat(faza.kolicina || 0) || 0;
                            if (fJm === 'm3') narucenoM3 = fKol;
                            else if (fJm === 'kom') narucenoM3 = fKol * vol1;
                            else if (fJm === 'm2') narucenoM3 = fKol * (deb / 100);
                            else if (fJm === 'm1') narucenoM3 = fKol * (deb / 100) * (sir / 100);
                        } else {
                            const obrJm = String(st.jm_obracun || st.jm_unos || 'm3').toLowerCase();
                            const obrKol = parseFloat(st.kolicina_obracun ?? st.kolicina ?? 0) || 0;
                            if (obrJm === 'm3') narucenoM3 = obrKol;
                            else if (obrJm === 'kom') narucenoM3 = obrKol * vol1;
                            else if (obrJm === 'm2') narucenoM3 = obrKol * (deb / 100);
                            else if (obrJm === 'm1') narucenoM3 = obrKol * (deb / 100) * (sir / 100);
                            if (!narucenoPrikaz && narucenoM3 > 0) {
                                prikazJm = 'm3';
                                narucenoPrikaz = narucenoM3;
                            }
                        }

                        let relPk = sviPaketiZaRn.filter(p => !p.je_nusproizvod && (p.broj_veze === rnId || p.rn_id === rnId) && (p.stavka_id ? p.stavka_id === st.id : p.naziv_proizvoda === st.naziv));
                        if (isFazni) relPk = relPk.filter(p => p.masina?.toUpperCase() === header.masina?.toUpperCase());

                        const napravljenoM3 = relPk.reduce((s, p) => s + izracunajMjereRedaPaketa(p).m3, 0);
                        const napravljenoPrikaz = pretvoriM3UJedinicu(napravljenoM3, prikazJm, deb, sir, duz);
                        const faliM3 = narucenoM3 - napravljenoM3;
                        const faliPrikaz = narucenoPrikaz - napravljenoPrikaz;
                        const procenat = narucenoM3 > 0 ? Math.min(100, Math.round((napravljenoM3 / narucenoM3) * 100)) : 0;

                        normaInfo = {
                            rnId,
                            kupac: nalog.kupac_naziv || '',
                            prikazJm,
                            narucenoPrikaz,
                            narucenoM3,
                            napravljenoPrikaz,
                            napravljenoM3,
                            faliPrikaz,
                            faliM3,
                            imaViska: faliM3 < -0.001,
                            jeGotovo: faliM3 >= -0.001 && faliM3 <= 0.001,
                            procenat,
                        };
                    }
                }

                return {
                    id: pid,
                    dimenzija: `${first.debljina}x${first.sirina}x${first.duzina} cm`,
                    proizvod: first.naziv_proizvoda,
                    m3: zbir.ukupnoM3,
                    stavke: zbir.brojStavki,
                    unesenoTekst: zbir.unesenoTekst,
                    jmGrupe: zbir.jmGrupe,
                    rnId,
                    kupac: nalog?.kupac_naziv || '',
                    normaInfo,
                    firstRow: first,
                    allRows: rows,
                };
            });

            setAktivniPaketiInfo(list.sort((a,b) => b.id.localeCompare(a.id)));

            if (rnIds.length > 0 && typeof window !== 'undefined') {
                let saved = [];
                let dismissed = [];
                try { saved = JSON.parse(localStorage.getItem(getZapocetiRnStorageKey(header.masina)) || '[]') || []; } catch {}
                try { dismissed = JSON.parse(localStorage.getItem(getIzbaceniRnStorageKey(header.masina)) || '[]') || []; } catch {}
                const dismissedSet = new Set(dismissed.map(x => String(x || '').toUpperCase().trim()));
                let merged = [...saved.map(x => String(x || '').toUpperCase().trim()).filter(Boolean)];
                let promjena = false;
                rnIds.forEach(rid => {
                    const cleanRid = String(rid || '').toUpperCase().trim();
                    if (cleanRid && !merged.includes(cleanRid) && !dismissedSet.has(cleanRid)) {
                        merged.push(cleanRid);
                        promjena = true;
                    }
                });
                if (promjena) {
                    setZapocetiNaloziIds(merged);
                    localStorage.setItem(getZapocetiRnStorageKey(header.masina), JSON.stringify(merged));
                }
            }
        } else {
            setActiveIzlazIds([]);
            setAktivniPaketiInfo([]);
        }
    };

    useEffect(() => {
        const fetchMasinaAtribute = async () => {
            if (!header?.masina) return;
            const { data } = await supabase.from('masine').select('atributi_paketa').eq('naziv', header.masina).maybeSingle();
            setDostupneOznake(data?.atributi_paketa || []);
            setOdabraneOznake([]); 
        };
        fetchMasinaAtribute();

        const ucitajDezurneRadnike = async () => {
            if (!header?.masina) return;
            const { data } = await supabase.from('aktivni_radnici').select('radnik_ime, uloga').eq('masina_naziv', header.masina).is('vrijeme_odjave', null);
            if (data) {
                const o = data.find(r => r.uloga === 'operater_dorada');
                const v = data.find(r => r.uloga === 'viljuskarista_dorada');
                if (o) { setOperater(o.radnik_ime); localStorage.setItem('dorada_operater', o.radnik_ime); }
                if (v) { setViljuskarista(v.radnik_ime); localStorage.setItem('dorada_viljuskarista', v.radnik_ime); }
            }
        };
        ucitajDezurneRadnike();
    }, [header?.masina]);

    const ucitajSveNeisporucenePakete = async () => {
        setUcitavamUlazPakete(true);
        try {
            const { data: rows } = await supabase
                .from('paketi')
                .select('id, paket_id, naziv_proizvoda, debljina, sirina, duzina, kolicina_ulaz, jm, kolicina_final, kolicina_m3, masina, mjesto, broj_veze, rn_id, status, oznake, otpremnica_id, created_at')
                .is('otpremnica_id', null)
                .gt('kolicina_final', 0)
                .order('created_at', { ascending: false })
                .limit(1000);

            const iskljuceniStatusi = new Set(['ISPORUČENO', 'ISPORUCENO', 'POTROŠENO_U_DORADI', 'POTROSENO_U_DORADI', 'POVRAT_REKLAMACIJA']);
            const byId = {};

            (rows || []).forEach((r) => {
                const pid = String(r.paket_id || '').trim();
                if (!pid) return;
                if (pid.toUpperCase().startsWith('POTROSENO-DORADA-')) return;
                const st = String(r.status || '').toUpperCase().trim();
                if (iskljuceniStatusi.has(st)) return;

                if (!byId[pid]) {
                    byId[pid] = {
                        paket_id: pid,
                        naziv_proizvoda: r.naziv_proizvoda || 'Nepoznat proizvod',
                        dimenzija: (r.debljina || r.sirina || r.duzina) ? `${r.debljina || 0}x${r.sirina || 0}x${r.duzina || 0} cm` : '',
                        masina: r.masina || '',
                        mjesto: r.mjesto || '',
                        broj_veze: r.broj_veze || r.rn_id || '',
                        status: r.status || 'NA STANJU',
                        oznake: Array.isArray(r.oznake) ? r.oznake : [],
                        ukupnoM3: 0,
                        stavke: 0,
                        jmMapa: {},
                        naziviSet: new Set(),
                        dimSet: new Set(),
                    };
                }

                const entry = byId[pid];
                const m3 = parseFloat(r.kolicina_final ?? r.kolicina_m3 ?? 0) || 0;
                entry.ukupnoM3 += m3;
                entry.stavke += 1;

                const jmKey = String(r.jm || 'kom').toLowerCase().trim();
                const ulazVal = parseFloat(r.kolicina_ulaz ?? 0);
                if (!isNaN(ulazVal) && ulazVal > 0) {
                    entry.jmMapa[jmKey] = (entry.jmMapa[jmKey] || 0) + ulazVal;
                }
                if (r.naziv_proizvoda) entry.naziviSet.add(r.naziv_proizvoda);
                if (r.debljina || r.sirina || r.duzina) entry.dimSet.add(`${r.debljina || 0}x${r.sirina || 0}x${r.duzina || 0}`);
            });

            const lista = Object.values(byId).map((p) => {
                const jmOrder = ['kom', 'm2', 'm1', 'm3'];
                const jmTekst = Object.keys(p.jmMapa)
                    .sort((a, b) => (jmOrder.indexOf(a) === -1 ? 99 : jmOrder.indexOf(a)) - (jmOrder.indexOf(b) === -1 ? 99 : jmOrder.indexOf(b)))
                    .map((k) => {
                        const v = p.jmMapa[k];
                        const lbl = k === 'm3' ? 'm³' : k === 'm2' ? 'm²' : k;
                        const num = k === 'kom'
                            ? (Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/\.?0+$/, ''))
                            : (k === 'm3' ? v.toFixed(3) : v.toFixed(2).replace(/\.?0+$/, ''));
                        return `${num} ${lbl}`;
                    })
                    .join(' + ');

                const searchHaystack = normalizujZaPretragu([
                    p.paket_id,
                    ...Array.from(p.naziviSet),
                    ...Array.from(p.dimSet),
                    p.dimenzija,
                    p.masina,
                    p.mjesto,
                    p.broj_veze,
                    ...(p.oznake || []),
                ].filter(Boolean).join(' '));

                return {
                    paket_id: p.paket_id,
                    naziv_proizvoda: p.naziv_proizvoda,
                    dimenzija: p.dimenzija,
                    masina: p.masina,
                    mjesto: p.mjesto,
                    broj_veze: p.broj_veze,
                    status: p.status,
                    oznake: p.oznake,
                    ukupnoM3: p.ukupnoM3,
                    stavke: p.stavke,
                    jmTekst,
                    searchHaystack,
                    normId: normalizujZaPretragu(p.paket_id),
                };
            });

            setSviNeisporuceniPaketi(lista);
        } catch (e) {
            console.error('Greška pri učitavanju neisporučenih paketa:', e);
        } finally {
            setUcitavamUlazPakete(false);
        }
    };

    useEffect(() => {
        ucitajSveNeisporucenePakete();

        let rtTimer = null;
        const paketiCh = supabase
            .channel(`dorada_paketi_live_${Math.random().toString(36).slice(2)}`)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'paketi' }, () => {
                if (rtTimer) clearTimeout(rtTimer);
                rtTimer = setTimeout(() => {
                    ucitajSveNeisporucenePakete();
                    ucitajSveZapoocetePakete();
                }, 350);
            })
            .subscribe();

        return () => {
            if (rtTimer) clearTimeout(rtTimer);
            supabase.removeChannel(paketiCh);
        };
    }, [header?.masina]);

    useEffect(() => {
        const handleOutside = (e) => {
            if (ulazSearchRef.current && !ulazSearchRef.current.contains(e.target)) {
                setUlazDropdownOpen(false);
            }
        };
        document.addEventListener('mousedown', handleOutside);
        return () => document.removeEventListener('mousedown', handleOutside);
    }, []);

    const filtriraniUlazPaketi = useMemo(() => {
        const q = normalizujZaPretragu(ulazScan);
        const tokeni = q ? q.split(/\s+/).filter(Boolean) : [];
        let matches = sviNeisporuceniPaketi;

        if (tokeni.length > 0) {
            matches = sviNeisporuceniPaketi.filter((p) => tokeni.every((t) => p.searchHaystack.includes(t)));
            matches = [...matches].sort((a, b) => {
                const aExact = a.normId === q ? 0 : a.normId.startsWith(q) ? 1 : a.normId.includes(q) ? 2 : 3;
                const bExact = b.normId === q ? 0 : b.normId.startsWith(q) ? 1 : b.normId.includes(q) ? 2 : 3;
                return aExact - bExact;
            });
        }
        return matches;
    }, [sviNeisporuceniPaketi, ulazScan]);

    const prikazaniUlazPaketi = useMemo(() => filtriraniUlazPaketi.slice(0, 60), [filtriraniUlazPaketi]);

    useEffect(() => {
        const fetchSve = async () => {
            if (!header?.masina) return;
            
            const { data: paks } = await supabase.from('paketi')
                .select('*')
                .gt('kolicina_final', 0)
                .is('otpremnica_id', null)
                .neq('masina', header.masina)
                .order('created_at', { ascending: false })
                .limit(100);
                
            const { data: techData } = await supabase.from('tehnologija_katalog').select('finalna_sifra, faze_jsonb');

            let validni = (paks || []).filter(p => String(p.status || '').toUpperCase() !== 'POTROŠENO_U_DORADI');

            if (radniNalog && tipNaloga === 'FAZNI') {
                validni = validni.filter(p => p.broj_veze === radniNalog);
                validni = validni.filter(p => {
                    const katItem = katalog.find(k => k.naziv === p.naziv_proizvoda);
                    if (!katItem) return true; 
                    
                    const bom = techData?.find(t => t.finalna_sifra === katItem.sifra);
                    if (!bom || !bom.faze_jsonb) return true; 
                    
                    const currIdx = bom.faze_jsonb.findIndex(f => f.masina.toUpperCase() === header.masina.toUpperCase());
                    if (currIdx > 0) {
                        const prevMasina = bom.faze_jsonb[currIdx - 1].masina.toUpperCase();
                        return p.masina?.toUpperCase() === prevMasina;
                    }
                    return true;
                });
            }

            setPredlozeniPaketi(validni);
        };
        fetchSve();
    }, [header?.masina, radniNalog, tipNaloga, katalog]);

    const handleNalogSelect = async (val, { dodajUTablu = true } = {}) => {
        if(!val) {
            setRadniNalog('');
            setTipNaloga(''); setRnStavke([]); setPredlozeniPaketi([]); ucitajSveZapoocetePakete();
            return [];
        }
        const rnKey = val.toUpperCase().trim();
        setRadniNalog(rnKey);
        setPrikaziSvePaketeOverride(false);
        setNalogPretraga('');
        if (dodajUTablu) dodajUZapoceteNaloge(rnKey);
        const {data} = await supabase.from('radni_nalozi').select('*').eq('id', rnKey).maybeSingle();
        if (data) {
            const { data: proizvedeniPaketi } = await supabase.from('paketi').select('paket_id, stavka_id, naziv_proizvoda, debljina, sirina, duzina, jm, kolicina_ulaz, kolicina_final, masina, je_nusproizvod, closed_at').eq('broj_veze', rnKey);
            setTipNaloga(data.tip_naloga || '');
            const ucitaneStavke = data.stavke_jsonb || data.stavke || [];
            const tehnologija = data.tehnologija_jsonb || {};
            const isFazni = data.tip_naloga === 'FAZNI';
            const aktuelniKatalog = katalogRef.current?.length > 0 ? katalogRef.current : katalog;
            let mapiraneStavke = [];

            if (ucitaneStavke.length > 0) {
                ucitaneStavke.forEach(s => {
                    const katItem = aktuelniKatalog.find(k => k.sifra === s.sifra) || {};
                    let dimenzije = katItem.sifra ? `${katItem.visina || '-'}x${katItem.sirina || '-'}x${katItem.duzina || '-'}` : (s.dimenzije || s.dimenzija || 'Nema u katalogu');
                    let naruceno = parseFloat(s.kolicina_obracun || s.kolicina || 0);
                    let jm = (s.jm_obracun || s.jm_unos || 'm3').toLowerCase();
                    let jmUnos = (s.jm_unos || jm).toLowerCase();
                    let narucenoUnos = parseFloat(s.kolicina_unos ?? naruceno ?? 0) || 0;
                    let oznake = []; let napravljeno = 0; let skica = null;

                    if (isFazni) {
                        const fazaZaOvuMasinu = (tehnologija[s.id] || []).find(f => f.masina?.toUpperCase() === header.masina?.toUpperCase());
                        if (!fazaZaOvuMasinu) return; 

                        dimenzije = fazaZaOvuMasinu.dimenzija || dimenzije;
                        naruceno = parseFloat(fazaZaOvuMasinu.kolicina || 0);
                        jm = (fazaZaOvuMasinu.jm || jm).toLowerCase();
                        jmUnos = jm;
                        narucenoUnos = naruceno;
                        oznake = fazaZaOvuMasinu.oznake || [];
                        napravljeno = parseFloat(s.napravljeno_po_fazama?.[header.masina] || 0);
                        skica = fazaZaOvuMasinu.skica_url || fazaZaOvuMasinu.dokument_url || s.skica_url || s.dokument_url;
                    } else {
                        napravljeno = parseFloat(s.napravljeno || 0);
                        skica = s.skica_url || s.dokument_url;
                    }

                    let v = 0, sir = 0, d = 0;
                    const dimRegex = String(dimenzije || '').match(/(\d+(?:[.,]\d+)?)\s*[xX*]\s*(\d+(?:[.,]\d+)?)\s*[xX*]\s*(\d+(?:[.,]\d+)?)/);
                    if (dimRegex) {
                        v = parseFloat(dimRegex[1].replace(',', '.'));
                        sir = parseFloat(dimRegex[2].replace(',', '.'));
                        d = parseFloat(dimRegex[3].replace(',', '.'));
                    } else {
                        v = parseFloat(katItem.visina) || 0;
                        sir = parseFloat(katItem.sirina) || 0;
                        d = parseFloat(katItem.duzina) || 0;
                    }
                    const vol1kom = (v > 0 && sir > 0 && d > 0) ? (v/100) * (sir/100) * (d/100) : 0;

                    let narucenoM3 = 0;
                    if (jm === 'm3') narucenoM3 = naruceno;
                    else if (jm === 'kom') narucenoM3 = naruceno * vol1kom;
                    else if (jm === 'm2') narucenoM3 = v > 0 ? naruceno * (v / 100) : 0;
                    else if (jm === 'm1') narucenoM3 = (v > 0 && sir > 0) ? naruceno * (v / 100) * (sir / 100) : 0;

                    let relPk = (proizvedeniPaketi || []).filter(p => !p.je_nusproizvod && (p.stavka_id ? p.stavka_id === s.id : p.naziv_proizvoda === s.naziv));
                    if (isFazni) relPk = relPk.filter(p => p.masina?.toUpperCase() === header.masina?.toUpperCase());
                    const paketiIds = [...new Set(relPk.map(p => p.paket_id).filter(Boolean))];
                    const otvoreniPaketiIds = [...new Set(
                        relPk
                            .filter(p => !p.closed_at && (!p.masina || !header?.masina || p.masina.toUpperCase() === header.masina.toUpperCase()))
                            .map(p => p.paket_id)
                            .filter(Boolean)
                    )];
                    const zatvoreniPaketiIds = paketiIds.filter(pid => !otvoreniPaketiIds.includes(pid));
                    const napravljenoIzPaketaM3 = relPk.reduce((acc, p) => acc + izracunajMjereRedaPaketa(p).m3, 0);
                    let napravljenoM3 = napravljenoIzPaketaM3;
                    if (napravljenoM3 <= 0 && napravljeno > 0) {
                        if (jm === 'm3') napravljenoM3 = napravljeno;
                        else if (jm === 'kom') napravljenoM3 = napravljeno * vol1kom;
                        else if (jm === 'm2') napravljenoM3 = v > 0 ? napravljeno * (v / 100) : 0;
                        else if (jm === 'm1') napravljenoM3 = (v > 0 && sir > 0) ? napravljeno * (v / 100) * (sir / 100) : 0;
                    }

                    mapiraneStavke.push({
                        id: s.id, sifra_proizvoda: s.sifra, naziv_proizvoda: s.naziv, jm: jm,
                        jmUnos, narucenoUnos, narucenoM3, napravljenoM3,
                        paketiIds, otvoreniPaketiIds, zatvoreniPaketiIds,
                        debljinaNum: v, sirinaNum: sir, duzinaNum: d,
                        kupac_naziv: data.kupac_naziv || '',
                        naruceno: naruceno, napravljeno: napravljeno,
                        dimenzije: dimenzije, vol1kom: vol1kom, predlozene_oznake: oznake,
                        isFazni: isFazni, skica_url: skica 
                    });
                });
                
                if(mapiraneStavke.length === 0 && isFazni) {
                    prikaziDialog({ tip: 'upozorenje', naslov: 'Nema Faza', poruka: `Ovaj nalog ne sadrži stavke predviđene za mašinu: ${header.masina}`, onCancel: zatvoriDialog });
                }
                setRnStavke(mapiraneStavke);
                return mapiraneStavke;
            } else { prikaziDialog({ tip: 'greska', naslov: 'Greška', poruka: `Nalog ${val} nema stavki!`, onCancel: zatvoriDialog }); setRnStavke([]); setTipNaloga(''); return []; }
        } else { prikaziDialog({ tip: 'greska', naslov: 'Greška', poruka: `Nalog ${val} ne postoji!`, onCancel: zatvoriDialog }); setRnStavke([]); setTipNaloga(''); return []; }
    };

    const pronadjiStavkuNalogaZaDimenzijuDorada = (listaStavki, { sifra = '', naziv = '', deb = '', sir = '', duz = '' } = {}) => {
        if (!Array.isArray(listaStavki) || listaStavki.length === 0) return null;
        const v = parseFloat(deb) || 0;
        const s = parseFloat(sir) || 0;
        const d = parseFloat(duz) || 0;
        const normNaziv = String(naziv || '').trim().toUpperCase();
        const normSifra = String(sifra || '').trim();

        return listaStavki.find(rs => {
            const nazivOk = (normSifra && String(rs.sifra_proizvoda || '').trim() === normSifra) ||
                (normNaziv && String(rs.naziv_proizvoda || '').trim().toUpperCase() === normNaziv);
            const imaRnDim = rs.debljinaNum > 0 && rs.sirinaNum > 0 && rs.duzinaNum > 0;
            if (imaRnDim && v > 0 && s > 0 && d > 0) {
                const dimOk = Math.abs(rs.debljinaNum - v) < 0.02 && Math.abs(rs.sirinaNum - s) < 0.02 && Math.abs(rs.duzinaNum - d) < 0.05;
                if (!dimOk) return false;
                return nazivOk || !normNaziv;
            }
            return nazivOk && !imaRnDim;
        }) || null;
    };

    const aktivirajStavkuDorade = (item, svjezeRnStavke = null, mod = 'dodaj', fokusiraj = true) => {
        if (!item) return;
        const itemRn = item.rn_id || (item.broj_veze && item.broj_veze !== 'SLOBODNA_ROBA' ? item.broj_veze : '');
        const jeSlobodanItem = !itemRn;
        const listaStavki = jeSlobodanItem ? [] : (svjezeRnStavke || rnStavke);
        const povezanaStavka = !jeSlobodanItem && (item.stavka_id
            ? listaStavki.find(rs => rs.id === item.stavka_id)
            : listaStavki.find(rs => rs.naziv_proizvoda === item.naziv_proizvoda));

        setPaketRezim(jeSlobodanItem ? 'SLOBODNO' : 'RN');
        setRucnoSlobodanPaket(jeSlobodanItem);

        const defaultJm = String(item.jm || povezanaStavka?.jmUnos || 'kom').toLowerCase();
        setActiveEditItem(item);
        setUpdateMode(mod);
        setForm(prev => ({
            ...prev,
            naziv: item.naziv_proizvoda || '',
            debljina: item.debljina ?? '',
            sirina: item.sirina ?? '',
            duzina: item.duzina ?? '',
            jm: ['kom', 'm3', 'm2', 'm1'].includes(defaultJm) ? defaultJm : 'kom',
            rn_jm: povezanaStavka?.jm || prev.rn_jm || 'm3',
            rn_stavka_id: jeSlobodanItem ? null : (item.stavka_id || povezanaStavka?.id || null),
            naruceno: jeSlobodanItem ? 0 : (povezanaStavka ? parseFloat(povezanaStavka.naruceno || 0).toFixed(4) : 0),
            napravljeno: jeSlobodanItem ? 0 : (povezanaStavka ? parseFloat(povezanaStavka.napravljeno || 0).toFixed(4) : 0),
            kolicina_ulaz: '',
        }));
        setOdabraneOznake(Array.isArray(item.oznake) ? item.oznake : []);
        if (fokusiraj) {
            setTimeout(() => dimRefs.kolicina.current?.focus(), 120);
        }
    };

    const handleStavkaSelect = async (stavka, overrideItems = null) => {
        let deb = '', sir = '', duz = '';
        if (stavka.dimenzije && stavka.dimenzije !== 'Nema u katalogu' && !stavka.dimenzije.includes('-')) {
            const parts = stavka.dimenzije.split(/x|\*/i);
            if (parts.length >= 3) { deb = parts[0].trim(); sir = parts[1].trim(); duz = parts[2].trim(); }
        } else {
            const {data: kat} = await supabase.from('katalog_proizvoda').select('*').eq('sifra', stavka.sifra_proizvoda).maybeSingle();
            deb = kat?.visina||''; sir = kat?.sirina||''; duz = kat?.duzina||'';
        }

        const aktuelneStavkePaketa = Array.isArray(overrideItems) ? overrideItems : (izlazPackageItems || []);

        const paketJeVecSlobodan = aktuelneStavkePaketa.length > 0 && (
            !aktuelneStavkePaketa[0]?.rn_id && (!aktuelneStavkePaketa[0]?.broj_veze || aktuelneStavkePaketa[0]?.broj_veze === 'SLOBODNA_ROBA')
        );

        const postojecaUPaketu = !paketJeVecSlobodan && aktuelneStavkePaketa.find(it =>
            (it.stavka_id && it.stavka_id === stavka.id) ||
            (it.naziv_proizvoda === stavka.naziv_proizvoda && String(it.debljina) === String(deb) && String(it.sirina) === String(sir) && String(it.duzina) === String(duz))
        );

        setDoradaModalOpen(true);
        setPrikaziStavkeUDoradi(false);

        if (postojecaUPaketu) {
            setPaketRezim('RN');
            setRucnoSlobodanPaket(false);
            aktivirajStavkuDorade(postojecaUPaketu, rnStavke, 'dodaj', true);
            return;
        }

        if (!paketJeVecSlobodan) {
            setPaketRezim('RN');
            setRucnoSlobodanPaket(false);
        }
        setActiveEditItem(null);
        setUpdateMode('dodaj');
        setForm({ 
            ...form, 
            naziv: stavka.naziv_proizvoda, 
            debljina: deb, sirina: sir, duzina: duz, 
            jm: stavka.jmUnos || 'kom',
            rn_jm: stavka.jm,
            rn_stavka_id: paketJeVecSlobodan ? null : stavka.id, 
            kolicina_ulaz: '',
            naruceno: paketJeVecSlobodan ? 0 : parseFloat(stavka.naruceno).toFixed(4), 
            napravljeno: paketJeVecSlobodan ? 0 : parseFloat(stavka.napravljeno || 0).toFixed(4) 
        });
        if (stavka.predlozene_oznake && stavka.predlozene_oznake.length > 0) {
            setOdabraneOznake(stavka.predlozene_oznake);
        } else {
            setOdabraneOznake([]);
        }
        setTimeout(() => {
            if (deb && sir && duz) dimRefs.kolicina.current?.focus();
            else dimRefs.debljina.current?.focus();
        }, 120);
    };

    const dohvatiOtvorenePaketeStavkeDorada = (stavka) => {
        if (!stavka) return [];
        const rnUpper = String(radniNalog || '').toUpperCase().trim();
        const aktivniSet = new Set((aktivniPaketiInfo || []).map(p => String(p.id || '').toUpperCase().trim()).filter(Boolean));

        const izAktivnih = (aktivniPaketiInfo || []).filter(p => {
            if (String(p.rnId || '').toUpperCase().trim() !== rnUpper) return false;
            const redovi = Array.isArray(p.allRows) && p.allRows.length > 0 ? p.allRows : (p.firstRow ? [p.firstRow] : []);
            return redovi.some(r => {
                if (r.stavka_id && stavka.id) return r.stavka_id === stavka.id;
                const dimOk = stavka.debljinaNum > 0 && stavka.sirinaNum > 0 && stavka.duzinaNum > 0
                    ? (Math.abs((parseFloat(r.debljina) || 0) - stavka.debljinaNum) < 0.02 &&
                       Math.abs((parseFloat(r.sirina) || 0) - stavka.sirinaNum) < 0.02 &&
                       Math.abs((parseFloat(r.duzina) || 0) - stavka.duzinaNum) < 0.05)
                    : true;
                return String(r.naziv_proizvoda || '').trim().toUpperCase() === String(stavka.naziv_proizvoda || '').trim().toUpperCase() && dimOk;
            });
        }).map(p => p.id);

        const rez = [...izAktivnih];
        (stavka.otvoreniPaketiIds || []).forEach(pid => {
            const norm = String(pid || '').toUpperCase().trim();
            if (!norm) return;
            if ((aktivniPaketiInfo.length === 0 || aktivniSet.has(norm)) && !rez.some(x => String(x).toUpperCase().trim() === norm)) {
                rez.push(pid);
            }
        });
        return rez;
    };

    const klikNaStavkuNalogaDorada = async (stavka, { forsirajNoviPaket = false, ciljniPaketId = null } = {}) => {
        if (!stavka) return;
        const otvoreniZaStavku = dohvatiOtvorenePaketeStavkeDorada(stavka);

        if (!forsirajNoviPaket && (ciljniPaketId || otvoreniZaStavku.length > 0)) {
            const pid = String(ciljniPaketId || otvoreniZaStavku[0]).toUpperCase().trim();
            setActiveIzlazIds(prev => prev.includes(pid) ? prev : [...prev, pid]);
            setSelectedIzlazId(pid);
            setZadnjaDoradaAkcija(null);
            setPrikaziStavkeUDoradi(false);
            setDoradaModalOpen(true);

            const { data } = await supabase.from('paketi').select('*').eq('paket_id', pid).order('created_at', { ascending: false });
            const rows = data || [];
            setIzlazPackageItems(rows);

            if (rows.length > 0) {
                setPaketRezim('RN');
                setRucnoSlobodanPaket(false);
                const ciljniRed = rows.find(r =>
                    (r.stavka_id && r.stavka_id === stavka.id) ||
                    (String(r.naziv_proizvoda || '').trim().toUpperCase() === String(stavka.naziv_proizvoda || '').trim().toUpperCase() &&
                     (stavka.debljinaNum <= 0 || Math.abs((parseFloat(r.debljina) || 0) - stavka.debljinaNum) < 0.02))
                ) || rows[0];
                aktivirajStavkuDorade(ciljniRed, rnStavke, 'dodaj', true);
            } else {
                await handleStavkaSelect(stavka, []);
            }
            return;
        }

        if (!forsirajNoviPaket && selectedIzlazId && izlazPackageItems.length === 0) {
            await handleStavkaSelect(stavka, []);
            return;
        }

        const dimOpis = stavka.dimenzije && stavka.dimenzije !== 'Nema u katalogu' ? `${stavka.dimenzije} cm — ` : '';
        prikaziDialog({
            tip: 'pitanje',
            naslov: 'Novi izlazni paket za stavku naloga',
            poruka: `Upišite ili skenirajte broj NOVOG izlaznog paketa za:\n${dimOpis}${stavka.naziv_proizvoda}${radniNalog ? `\n(Radni nalog: ${radniNalog})` : ''}`,
            requireInput: true,
            inputPlaceholder: 'Npr. 00195...',
            confirmText: '🚀 OTVORI PAKET',
            cancelText: '✕ ODUSTANI',
            onConfirm: async (uneseniBroj) => {
                const noviPid = String(uneseniBroj || '').toUpperCase().trim();
                if (!noviPid) return;
                zatvoriDialog();
                setActiveIzlazIds(prev => prev.includes(noviPid) ? prev : [...prev, noviPid]);
                setSelectedIzlazId(noviPid);
                setZadnjaDoradaAkcija(null);
                setPrikaziStavkeUDoradi(false);
                setIzlazScan('');

                const { data: postRedovi } = await supabase.from('paketi').select('*').eq('paket_id', noviPid).order('created_at', { ascending: false });
                const rows = postRedovi || [];
                setIzlazPackageItems(rows);
                await handleStavkaSelect(stavka, rows);
            },
            onCancel: zatvoriDialog,
        });
    };

    const processUlaz = async (val) => {
        let id = val.toUpperCase().trim();
        
        const { data: checkR } = await supabase.from('paketi')
            .select('paket_id')
            .eq('paket_id', `${id}-R`)
            .is('otpremnica_id', null)
            .gt('kolicina_final', 0)
            .limit(1);
           
        if (checkR && checkR.length > 0) {
            id = `${id}-R`; 
        }

        if (activeUlazIds.includes(id)) { setUlazScan(''); return; }
        
        const { data: rawData, error } = await supabase
            .from('paketi')
            .select('*')
            .eq('paket_id', id)
            .is('otpremnica_id', null)
            .gt('kolicina_final', 0);
        if (error) { prikaziDialog({ tip: 'greska', naslov: 'Baza Greška', poruka: error.message, onCancel: zatvoriDialog }); setUlazScan(''); return; }

        const data = (rawData || []).filter(p => String(p.status || '').toUpperCase() !== 'POTROŠENO_U_DORADI' && String(p.status || '').toUpperCase() !== 'ISPORUČENO');

        if (data && data.length > 0) { 
            const paket = data[0];
            setActiveUlazIds(prev => [...prev, id]); 
            setUlazneStavke(prev => [...prev, ...data]);
            setUlazScan(''); 

            // Ako desna forma još nema odabran naziv, predloži naziv sa ulaznog paketa
            if (!form.naziv && paket.naziv_proizvoda) {
                setForm(prev => ({ ...prev, naziv: paket.naziv_proizvoda }));
            }

            if (id.endsWith('-R')) {
                 toast.warning(`⚠️ PAŽNJA: Ovaj paket (${id}) je VRAĆENA REKLAMACIJA!`);
            }

            if (paket.broj_veze && !radniNalog) {
                prikaziDialog({
                    tip: 'info', naslov: 'Vezani Nalog',
                    poruka: `Skenirani paket pripada Radnom Nalogu: ${paket.broj_veze}\nŽelite li automatski učitati taj nalog na mašinu?`,
                    confirmText: '✅ DA, UČITAJ', cancelText: '✕ NE',
                    onConfirm: () => { handleNalogSelect(paket.broj_veze); zatvoriDialog(); },
                    onCancel: zatvoriDialog
                });
            }
        } else { 
            prikaziDialog({ tip: 'upozorenje', naslov: 'Paket ne postoji', poruka: `ULAZNI paket ${id} ne postoji u bazi, ili je njegova količina nula (potrošen)!`, onCancel: zatvoriDialog });
            setUlazScan(''); 
        }
    };

    const handleUlazInput = (val, isEnter = false) => {
        setUlazScan(val);
        setUlazDropdownOpen(true);
        setUlazHighlightIdx(0);
        if (ulazTimerRef.current) clearTimeout(ulazTimerRef.current);
        if (!val) return;
        if (isEnter) {
            setUlazDropdownOpen(false);
            processUlaz(val);
        }
    };

    const handleUlazKeyDown = (e) => {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setUlazDropdownOpen(true);
            setUlazHighlightIdx((prev) => (prikazaniUlazPaketi.length > 0 ? Math.min(prev + 1, prikazaniUlazPaketi.length - 1) : 0));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setUlazHighlightIdx((prev) => Math.max(prev - 1, 0));
        } else if (e.key === 'Escape') {
            setUlazDropdownOpen(false);
        } else if (e.key === 'Enter') {
            e.preventDefault();
            const cleanVal = String(ulazScan || '').trim();
            if (!cleanVal) return;
            const exact = filtriraniUlazPaketi.find((p) => p.normId === normalizujZaPretragu(cleanVal));
            if (exact) {
                setUlazDropdownOpen(false);
                processUlaz(exact.paket_id);
            } else if (ulazDropdownOpen && prikazaniUlazPaketi[ulazHighlightIdx]) {
                setUlazDropdownOpen(false);
                processUlaz(prikazaniUlazPaketi[ulazHighlightIdx].paket_id);
            } else {
                setUlazDropdownOpen(false);
                processUlaz(cleanVal);
            }
        }
    };

    const odaberiUlazIzDropDowna = (paketItem) => {
        if (!paketItem?.paket_id) return;
        setUlazDropdownOpen(false);
        processUlaz(paketItem.paket_id);
    };

    // 🟢 POPRAVLJENO RAZDUŽIVANJE ULAZNOG PAKETA: Ažurira i kolicina_final i komade, poštuje DB constraint i odmah zatvara modal uz potvrdu!
    const potvrdiRazduzivanje = async () => {
        if (!razduziKol || isNaN(razduziKol)) {
            return toast.warning("Unesite ispravnu količinu za razduživanje!");
        }
        const unos = parseFloat(razduziKol.toString().replace(',', '.'));
        if (unos <= 0) {
            return toast.error("Količina mora biti veća od 0!");
        }

        const v = parseFloat(razduziZapis.debljina) || 1;
        const s = parseFloat(razduziZapis.sirina) || 1;
        const d = parseFloat(razduziZapis.duzina) || 1;
        const vol1Kom = (v / 100) * (s / 100) * (d / 100);

        let unosM3 = unos;
        if (razduziJm === 'kom') unosM3 = unos * vol1Kom;
        else if (razduziJm === 'm2') unosM3 = unos * (v / 100);
        else if (razduziJm === 'm1') unosM3 = unos * (v / 100) * (s / 100);

        const trenutnoNaStanju = parseFloat(razduziZapis.kolicina_final || 0);
        if (razduziMod === 'potroseno' && unosM3 > trenutnoNaStanju + 0.0005) {
            return toast.error(`Ne možete potrošiti ${unosM3.toFixed(3)} m³ jer je na paketu dostupno ${trenutnoNaStanju.toFixed(3)} m³!`);
        }
        if (razduziMod === 'ostalo' && unosM3 > trenutnoNaStanju + 0.0005) {
            return toast.error(`Preostalo stanje (${unosM3.toFixed(3)} m³) ne može biti veće od trenutnog stanja paketa (${trenutnoNaStanju.toFixed(3)} m³)!`);
        }

        let preostalo = 0;
        if (razduziMod === 'potroseno') preostalo = trenutnoNaStanju - unosM3;
        else if (razduziMod === 'ostalo') preostalo = unosM3;
        if (preostalo < 0) preostalo = 0;

        const novaKolM3 = preostalo <= 0.0005 ? 0 : parseFloat(preostalo.toFixed(4));
        const noviKomadi = vol1Kom > 0 && novaKolM3 > 0 ? Math.max(1, Math.round(novaKolM3 / vol1Kom)) : 1;

        const izvrsiRazduzivanje = async () => {
            const potrosenoM3 = Math.max(0, trenutnoNaStanju - novaKolM3);
            const stariKomadi = parseFloat(razduziZapis.kolicina_ulaz ?? razduziZapis.komada ?? (vol1Kom > 0 ? Math.round(trenutnoNaStanju / vol1Kom) : 0));
            const potrosenoKom = Math.max(0, Math.round(stariKomadi - (novaKolM3 === 0 ? 0 : noviKomadi)));

            setPotrosenoUlazM3Map(prev => {
                const novo = { ...prev, [razduziZapis.paket_id]: (prev[razduziZapis.paket_id] || 0) + potrosenoM3 };
                if (typeof window !== 'undefined') localStorage.setItem('dorada_potroseno_map', JSON.stringify(novo));
                return novo;
            });

            if (novaKolM3 === 0) {
                const { error } = await supabase
                    .from('paketi')
                    .update({
                        otpremnica_id: `POTROSENO-DORADA-${header?.datum || new Date().toISOString().split('T')[0]}`,
                        status: 'POTROŠENO_U_DORADI',
                        closed_at: razduziZapis.closed_at || new Date().toISOString()
                    })
                    .eq('id', razduziZapis.id);

                if (error) {
                    toast.error("Baza Greška: " + error.message);
                    return;
                }

                await supabase.from('sistem_audit_log').insert([{
                    korisnik: user?.ime_prezime || 'Dorada',
                    akcija: 'POTROŠNJA_PAKETA_DORADA',
                    detalji: `Paket ${razduziZapis.paket_id}: Potpuna potrošnja u Doradi (${header?.masina || 'Dorada'}). Potrošeno: ${stariKomadi} kom (${trenutnoNaStanju.toFixed(3)} m³) -> Preostalo: 0 kom (0.000 m³).`,
                    nivo_alarma: 'INFO',
                    pregledano: true,
                }]);

                setUlazneStavke(prev => prev.filter(st => st.id !== razduziZapis.id));
                toast.success(`✅ Paket ${razduziZapis.paket_id} je u potpunosti potrošen i razdužen!`);
            } else {
                const { error } = await supabase
                    .from('paketi')
                    .update({
                        kolicina_final: novaKolM3,
                        kubikaza: novaKolM3,
                        kolicina_m3: novaKolM3,
                        kolicina_ulaz: noviKomadi,
                        komada: noviKomadi,
                        jm: 'kom'
                    })
                    .eq('id', razduziZapis.id);

                if (error) {
                    toast.error("Baza Greška: " + error.message);
                    return;
                }

                await supabase.from('sistem_audit_log').insert([{
                    korisnik: user?.ime_prezime || 'Dorada',
                    akcija: 'DJELIMIČNA_POTROŠNJA_DORADA',
                    detalji: `Paket ${razduziZapis.paket_id}: Djelimična potrošnja u Doradi (${header?.masina || 'Dorada'}). Potrošeno: ${potrosenoKom} kom (${potrosenoM3.toFixed(3)} m³). Stanje paketa umanjeno sa ${stariKomadi} kom (${trenutnoNaStanju.toFixed(3)} m³) na ${noviKomadi} kom (${novaKolM3.toFixed(3)} m³).`,
                    nivo_alarma: 'INFO',
                    pregledano: true,
                }]);

                setUlazneStavke(prev => prev.map(st => st.id === razduziZapis.id ? {
                    ...st,
                    kolicina_final: novaKolM3,
                    kolicina_ulaz: noviKomadi,
                    komada: noviKomadi
                } : st));
                toast.success(`✅ Razduženo ${potrosenoM3.toFixed(3)} m³ sa paketa ${razduziZapis.paket_id}! Preostalo: ${novaKolM3.toFixed(3)} m³ (${noviKomadi} kom).`);
            }

            ucitajSveNeisporucenePakete();
            setRazduziZapis(null);
            setRazduziKol('');
            zatvoriDialog();
        };

        if (novaKolM3 === 0) {
            setRazduziZapis(null);
            prikaziDialog({
                tip: 'upozorenje',
                naslov: 'Potvrda Potpune Potrošnje',
                poruka: `Stanje ove stavke (${razduziZapis.paket_id}) će pasti na NULU i biće potpuno razdužena sa ulaza.\nDa li ste sigurni?`,
                confirmText: '✅ DA, RAZDUŽI',
                cancelText: '✕ ODUSTANI',
                onConfirm: izvrsiRazduzivanje,
                onCancel: zatvoriDialog
            });
        } else {
            await izvrsiRazduzivanje();
        }
    };

    const ukloniIzAktivnihUlaza = (paket_id) => {
        setActiveUlazIds(prev => prev.filter(id => id !== paket_id));
        setUlazneStavke(prev => prev.filter(s => s.paket_id !== paket_id));
        setPotrosenoUlazM3Map(prev => {
            const kopija = { ...prev };
            delete kopija[paket_id];
            try { if (typeof window !== 'undefined') localStorage.setItem('dorada_potroseno_map', JSON.stringify(kopija)); } catch (e) {}
            return kopija;
        });
    };
    useEffect(() => {
        if (!doradaModalOpen) return;
        const onKey = (e) => {
            if (e.key === 'Escape' && !dialog.isOpen && !isScanning && !razduziZapis) {
                setDoradaModalOpen(false);
            }
        };
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        window.addEventListener('keydown', onKey);
        return () => {
            document.body.style.overflow = prevOverflow;
            window.removeEventListener('keydown', onKey);
        };
    }, [doradaModalOpen, dialog.isOpen, isScanning, razduziZapis]);

    const processIzlaz = async (val) => {
        const id = val.toUpperCase().trim();
        if (!id) return;
        const vecZapocetNaMasini = activeIzlazIds.includes(id) || aktivniPaketiInfo.some(p => p.id.toUpperCase() === id);
        if (!vecZapocetNaMasini) {
            const { data: existing } = await supabase.from('paketi').select('*').eq('paket_id', id);
            if (existing && existing.length > 0) {
                const spisak = existing.map(i => `- ${i.naziv_proizvoda}: ${i.kolicina_ulaz || 0} ${i.jm || 'kom'} (${i.kolicina_final} m³)`).join('\n');
                return prikaziDialog({
                    tip: 'info', naslov: 'Paket Pronađen',
                    poruka: `📦 PAKET VEĆ POSTOJI: ${id}\n\nTrenutno sadrži:\n${spisak}\n\nDa li želite AŽURIRATI ovaj paket?`,
                    confirmText: '✅ AŽURIRAJ', cancelText: '✕ PONIŠTI',
                    onConfirm: () => {
                        setActiveIzlazIds(p => [...p, id]);
                        setSelectedIzlazId(id);
                        setZadnjaDoradaAkcija(null);
                        setPrikaziStavkeUDoradi(false);
                        setDoradaModalOpen(true);
                        fetchIzlaz(id, { autoSelectEdit: true, fokusiraj: true });
                        setIzlazScan('');
                        zatvoriDialog();
                        ucitajSveZapoocetePakete();
                    },
                    onCancel: () => { setIzlazScan(''); zatvoriDialog(); }
                });
            }
            setActiveIzlazIds(p => [...p, id]);
            ucitajSveZapoocetePakete();
        }
        setSelectedIzlazId(id);
        setZadnjaDoradaAkcija(null);
        setPrikaziStavkeUDoradi(false);
        setDoradaModalOpen(true);
        fetchIzlaz(id, { autoSelectEdit: vecZapocetNaMasini, fokusiraj: true });
        setIzlazScan('');
    };
    const handleIzlazInput = (val, isEnter = false) => {
        setIzlazScan(val);
        if (izlazTimerRef.current) clearTimeout(izlazTimerRef.current);
        if (!val) return;
        if (isEnter) processIzlaz(val);
        else izlazTimerRef.current = setTimeout(() => processIzlaz(val), 2000);
    };
    const fetchIzlaz = async (pid, { autoSelectEdit = false, keepEditItemId = null, fokusiraj = false } = {}) => { 
        const { data } = await supabase.from('paketi').select('*').eq('paket_id', pid).order('created_at', { ascending: false });
        const rows = data || [];
        setIzlazPackageItems(rows); 

        if (rows.length > 0) {
            const rnVeza = rows[0].rn_id || (rows[0].broj_veze && rows[0].broj_veze !== 'SLOBODNA_ROBA' ? rows[0].broj_veze : '');
            let ucitaneRnStavke = rnStavke;
            if (rnVeza) {
                setPaketRezim('RN');
                setRucnoSlobodanPaket(false);
                if (rnVeza.toUpperCase() !== String(radniNalogRef.current || '').toUpperCase()) {
                    ucitaneRnStavke = await handleNalogSelect(rnVeza);
                }
            } else {
                // Otvoren je SLOBODAN paket (Bez radnog naloga) -> zadrži izabrani radni nalog u pozadini, ali zaključaj ovaj paket u SLOBODNO
                setPaketRezim('SLOBODNO');
                setRucnoSlobodanPaket(true);
                ucitaneRnStavke = [];
            }

            if (keepEditItemId) {
                const azurirana = rows.find(r => r.id === keepEditItemId) || rows[0];
                aktivirajStavkuDorade(azurirana, ucitaneRnStavke, 'dodaj', false);
            } else if (autoSelectEdit) {
                aktivirajStavkuDorade(rows[0], ucitaneRnStavke, 'dodaj', fokusiraj);
            }
        } else {
            setForm({ naziv: '', debljina: '', sirina: '', duzina: '', kolicina_ulaz: '', jm: 'kom', rn_jm: 'm3', rn_stavka_id: null, naruceno: 0, napravljeno: 0 });
            setOdabraneOznake([]);
            setActiveEditItem(null);
            setUpdateMode('dodaj');
            setPaketRezim(radniNalogRef.current ? 'RN' : 'SLOBODNO');
            setRucnoSlobodanPaket(!radniNalogRef.current);
        }
    };
    const toggleOznaka = (o) => { setOdabraneOznake(prev => prev.includes(o) ? prev.filter(x => x !== o) : [...prev, o]); };
    
    const saveIzlaz = async () => {
        if (!selectedIzlazId) return prikaziDialog({ tip: 'upozorenje', naslov: 'Fali Paket', poruka: "Prvo skenirajte IZLAZNI PAKET!", onCancel: zatvoriDialog });
        const unosNum = parseFloat(form.kolicina_ulaz);
        if (isNaN(unosNum) || unosNum <= 0) return prikaziDialog({ tip: 'upozorenje', naslov: 'Neispravna Količina', poruka: "Količina mora biti veća od nule (0)!", onCancel: zatvoriDialog });
        const debNum = parseFloat(form.debljina); const sirNum = parseFloat(form.sirina); const duzNum = parseFloat(form.duzina);
        if (isNaN(debNum) || debNum <= 0 || isNaN(sirNum) || sirNum <= 0 || isNaN(duzNum) || duzNum <= 0) return prikaziDialog({ tip: 'upozorenje', naslov: 'Neispravne Dimenzije', poruka: "Sve dimenzije (Debljina, Širina, Dužina u cm) moraju biti unesene i veće od nule!", onCancel: zatvoriDialog });
        const izvrsiProcesSnimanja = async () => {
            const timeNow = new Date().toLocaleTimeString('de-DE');
            const unosKol = parseFloat(form.kolicina_ulaz);
            const v = parseFloat(form.debljina) || 1; const s = parseFloat(form.sirina) || 1; const d = parseFloat(form.duzina) || 1;

            const vol1Kom = (v/100) * (s/100) * (d/100);
            let komada = unosKol;
            if (form.jm === 'm3') komada = vol1Kom > 0 ? unosKol / vol1Kom : 0;
            else if (form.jm === 'm2') komada = unosKol / ((s/100) * (d/100));
            else if (form.jm === 'm1') komada = unosKol / (d/100);

            const qtyZaPaket = form.jm === 'm3'
                ? parseFloat(unosKol.toFixed(6))
                : parseFloat((komada * vol1Kom).toFixed(6));
            let isNusProizvod = false;
            let currentRnStavka = null;
            if (paketRezim === 'RN' && radniNalog) {
                const kandidatId = form.rn_stavka_id || activeEditItem?.stavka_id || null;
                if (kandidatId) {
                    const nadjena = rnStavke.find(rs => rs.id === kandidatId) || null;
                    if (nadjena) {
                        const imaRnDim = nadjena.debljinaNum > 0 && nadjena.sirinaNum > 0 && nadjena.duzinaNum > 0;
                        const dimOdgovara = !imaRnDim || (Math.abs(nadjena.debljinaNum - v) < 0.02 && Math.abs(nadjena.sirinaNum - s) < 0.02 && Math.abs(nadjena.duzinaNum - d) < 0.05);
                        if (dimOdgovara) currentRnStavka = nadjena;
                    }
                }
                if (!currentRnStavka) {
                    currentRnStavka = pronadjiStavkuNalogaZaDimenzijuDorada(rnStavke, {
                        naziv: form.naziv || activeEditItem?.naziv_proizvoda,
                        deb: v,
                        sir: s,
                        duz: d,
                    });
                }
            }

            if (activeEditItem && updateMode === 'oduzmi') {
                const trenutnoStavkaM3 = parseFloat(activeEditItem.kolicina_final || 0);
                if (qtyZaPaket > trenutnoStavkaM3 + 0.0005) {
                    return prikaziDialog({
                        tip: 'upozorenje',
                        naslov: 'Preveliko Oduzimanje',
                        poruka: `Ne možete oduzeti ${qtyZaPaket.toFixed(3)} m³ jer ova stavka trenutno ima ${trenutnoStavkaM3.toFixed(3)} m³!`,
                        onCancel: zatvoriDialog
                    });
                }
            }

            if (currentRnStavka && !isNusProizvod && (!activeEditItem || updateMode === 'dodaj') && !activeUlazIds.includes(selectedIzlazId)) {
                const vecNapravljeno = parseFloat(currentRnStavka.napravljeno) || 0;
                const naruceno = parseFloat(currentRnStavka.naruceno) || 0;
                
                let kolikoSadPravimo = komada;
                if (currentRnStavka.jm === 'm3') kolikoSadPravimo = qtyZaPaket;
                else if (currentRnStavka.jm === 'm2') kolikoSadPravimo = komada * (s/100) * (d/100);
                else if (currentRnStavka.jm === 'm1') kolikoSadPravimo = komada * (d/100);
                
                if (naruceno > 0 && (vecNapravljeno + kolikoSadPravimo) > naruceno + 0.001) {
                    const preostalo = Math.max(0, naruceno - vecNapravljeno);
                    return prikaziDialog({
                        tip: 'upozorenje', naslov: 'Prelazite Normu!',
                        poruka: `Za ovaj Radni Nalog je preostalo samo: ${preostalo.toFixed(3)} ${currentRnStavka.jm}.\nVi pokušavate dodati: ${kolikoSadPravimo.toFixed(3)} ${currentRnStavka.jm}.\n\nDa li ste sigurni da želite napraviti ovaj višak?`,
                        confirmText: '✅ DA, NAPRAVI VIŠAK', cancelText: '✕ PREKINI',
                        onConfirm: () => { zavrsiSnimanjeUBazu(qtyZaPaket, isNusProizvod, currentRnStavka, komada, v, s, d); zatvoriDialog(); },
                        onCancel: zatvoriDialog
                    });
                }
            }
            await zavrsiSnimanjeUBazu(qtyZaPaket, isNusProizvod, currentRnStavka, komada, v, s, d);
        };

        if (activeUlazIds.length === 0) {
            prikaziDialog({
                tip: 'upozorenje', naslov: 'Nema Sirovine',
                poruka: "Niste učitali nijedan ULAZNI paket (sirovinu). Da li sigurno želite snimiti izlaz bez porijekla?",
                confirmText: '✅ DA, SNIMI', cancelText: '✕ ODUSTANI',
                onConfirm: () => { zatvoriDialog(); izvrsiProcesSnimanja(); },
                onCancel: zatvoriDialog
            });
        } else {
            await izvrsiProcesSnimanja();
        }
    };

    const zavrsiSnimanjeUBazu = async (qtyZaPaket, isNusProizvod, currentRnStavka, komada, v, s, d) => {
        const timeNow = new Date().toLocaleTimeString('de-DE');
        let aktuelniRadnici = null;
        if (!daLiJeOffline()) {
            try {
                const radRes = await supabase.from('aktivni_radnici').select('radnik_ime').eq('masina_naziv', header.masina).is('vrijeme_odjave', null);
                aktuelniRadnici = radRes.data;
            } catch (e) {}
        }
        const ostaliRadnici = aktuelniRadnici ? aktuelniRadnici.map(r => r.radnik_ime).filter(ime => ime !== operater && ime !== viljuskarista) : [];
        const sviRadniciPilana = [operater, viljuskarista, ...ostaliRadnici].filter(Boolean).join(', ');
        const nazivZaSnimanje = (form.naziv || ulazneStavke[0]?.naziv_proizvoda || `Dorada ${v}x${s}x${d} cm`).trim();
        
        const paketJeZaNalog = Boolean(paketRezim === 'RN' && radniNalog && currentRnStavka);
        const usedStavkaId = paketJeZaNalog ? currentRnStavka.id : null;
        const editedId = activeEditItem?.id || null;
        let rnZaSinhronizaciju = '';

        if (activeEditItem) {
            const postojeciRn = activeEditItem.rn_id || (activeEditItem.broj_veze && activeEditItem.broj_veze !== 'SLOBODNA_ROBA' ? activeEditItem.broj_veze : '');
            rnZaSinhronizaciju = postojeciRn;
            const novaKolicinaFinal = updateMode === 'dodaj'
                ? parseFloat(activeEditItem.kolicina_final || 0) + qtyZaPaket
                : Math.max(0, parseFloat(activeEditItem.kolicina_final || 0) - qtyZaPaket);
            const stavkaJm = String(activeEditItem.jm || form.jm || 'kom').toLowerCase().trim();
            const novaKolicinaUlaz = parseFloat(
                pretvoriM3UJedinicu(novaKolicinaFinal, stavkaJm, v, s, d).toFixed(stavkaJm === 'kom' ? 2 : 4)
            );

            const updateFields = { 
                vrijeme_tekst: timeNow, snimio_korisnik: user?.ime_prezime || 'Nepoznat',
                radnici_pilana: sviRadniciPilana, brentista: operater, viljuskarista: viljuskarista,
                oznake: odabraneOznake.length > 0 ? odabraneOznake : activeEditItem.oznake,
                broj_veze: postojeciRn ? postojeciRn : 'SLOBODNA_ROBA',
                rn_id: postojeciRn ? postojeciRn : null,
                stavka_id: postojeciRn ? (activeEditItem.stavka_id || usedStavkaId) : null,
                je_nusproizvod: false, masina: header.masina,
                kolicina_ulaz: novaKolicinaUlaz,
                kolicina_final: parseFloat(novaKolicinaFinal.toFixed(6))
            };

            const spasiDoradaOfflineUpdate = () => {
                dodajUOfflineRed({
                    tip: 'DORADA_PAKET_UPDATE',
                    opis: `Dorada paket ${selectedIzlazId} (${updateMode === 'oduzmi' ? '-' : '+'}${qtyZaPaket.toFixed(3)} m³)`,
                    data: { rowId: activeEditItem.id, updateFields },
                });
                setIzlazPackageItems(prev => prev.map(it => it.id === activeEditItem.id ? { ...it, ...updateFields } : it));
                setActiveEditItem(prev => prev ? { ...prev, ...updateFields } : prev);
                setForm(f => ({ ...f, kolicina_ulaz: '' }));
            };

            if (daLiJeOffline()) { spasiDoradaOfflineUpdate(); return; }
            let upErr = null;
            try {
                const { error } = await supabase.from('paketi').update(updateFields).eq('id', activeEditItem.id);
                upErr = error;
            } catch (netErr) { upErr = netErr; }
            if (upErr) {
                if (daLiJeMreznaGreska(upErr)) { spasiDoradaOfflineUpdate(); return; }
                return prikaziDialog({ tip: 'greska', naslov: 'Baza Greška', poruka: upErr.message || String(upErr), onCancel: zatvoriDialog });
            }
        } else {
            rnZaSinhronizaciju = paketJeZaNalog ? radniNalog : '';
            const payload = { 
                paket_id: selectedIzlazId, naziv_proizvoda: nazivZaSnimanje, debljina: parseFloat(form.debljina), sirina: parseFloat(form.sirina), duzina: parseFloat(form.duzina), 
                kolicina_ulaz: parseFloat(form.kolicina_ulaz), jm: form.jm, kolicina_final: qtyZaPaket, mjesto: header.mjesto, masina: header.masina, 
                snimio_korisnik: user?.ime_prezime || 'Nepoznat', radnici_pilana: sviRadniciPilana, brentista: operater, viljuskarista: viljuskarista,
                vrijeme_tekst: timeNow, datum_yyyy_mm: header.datum, ai_sirovina_ids: activeUlazIds.length > 0 ? activeUlazIds : null, oznake: odabraneOznake, 
                broj_veze: paketJeZaNalog ? radniNalog : 'SLOBODNA_ROBA',
                rn_id: paketJeZaNalog ? radniNalog : null,
                stavka_id: paketJeZaNalog ? usedStavkaId : null,
                je_nusproizvod: false 
            };

            const spasiDoradaOfflineInsert = () => {
                dodajUOfflineRed({
                    tip: 'DORADA_PAKET_INSERT',
                    opis: `Dorada paket ${selectedIzlazId} — ${nazivZaSnimanje} (${qtyZaPaket.toFixed(3)} m³)`,
                    data: { payload },
                });
                setIzlazPackageItems(prev => [{ id: `offline-${Date.now()}`, ...payload }, ...prev]);
                setForm(f => ({ ...f, kolicina_ulaz: '' }));
            };

            if (daLiJeOffline()) { spasiDoradaOfflineInsert(); return; }

            let insErr = null;
            try {
                // Ako dodajemo novi red u prethodno zatvoren paket, ponovo otvori postojeće redove da se ukupna kubikaža zbraja!
                await supabase.from('paketi').update({ closed_at: null }).eq('paket_id', selectedIzlazId).not('closed_at', 'is', null);
                const { error } = await supabase.from('paketi').insert([payload]);
                insErr = error;
            } catch (netErr) { insErr = netErr; }
            if (insErr) {
                if (daLiJeMreznaGreska(insErr)) { spasiDoradaOfflineInsert(); return; }
                return prikaziDialog({ tip: 'greska', naslov: 'Baza Greška', poruka: insErr.message || String(insErr), onCancel: zatvoriDialog });
            }
        }

        if (rnZaSinhronizaciju && currentRnStavka) {
            const rn_jm = (currentRnStavka.jm || form.rn_jm || 'm3').toLowerCase();
            let deltaZaRN = komada;
            if (rn_jm === 'm3') deltaZaRN = qtyZaPaket;
            else if (rn_jm === 'm2') deltaZaRN = komada * (s/100) * (d/100);
            else if (rn_jm === 'm1') deltaZaRN = komada * (d/100);
            if (activeEditItem && updateMode === 'oduzmi') deltaZaRN = -deltaZaRN;

            const {data: rn_latest} = await supabase.from('radni_nalozi').select('stavke_jsonb, tip_naloga').eq('id', rnZaSinhronizaciju.toUpperCase()).maybeSingle();
            if (rn_latest && rn_latest.stavke_jsonb) {
                const isFazni = rn_latest.tip_naloga === 'FAZNI';
                const azuriraneStavke = rn_latest.stavke_jsonb.map(st => {
                    if (st.id === currentRnStavka.id) {
                        if (isFazni) {
                            const trenutnoFaza = parseFloat(st.napravljeno_po_fazama?.[header.masina] || 0);
                            return { ...st, napravljeno_po_fazama: { ...(st.napravljeno_po_fazama || {}), [header.masina]: parseFloat(Math.max(0, trenutnoFaza + deltaZaRN).toFixed(4)) } };
                        } else {
                            const novaKol = Math.max(0, (parseFloat(st.napravljeno) || 0) + deltaZaRN);
                            return { ...st, napravljeno: parseFloat(novaKol.toFixed(4)) };
                        }
                    }
                    return st;
                });
                await supabase.from('radni_nalozi').update({ stavke_jsonb: azuriraneStavke }).eq('id', rnZaSinhronizaciju.toUpperCase());
            }
            if (String(radniNalog || '').toUpperCase() === String(rnZaSinhronizaciju).toUpperCase()) {
                await handleNalogSelect(rnZaSinhronizaciju, { dodajUTablu: false });
            }
        }

        setZadnjaDoradaAkcija({
            tekst: `${activeEditItem && updateMode === 'oduzmi' ? 'Oduzeto' : 'Dodano'} ${formatirajBrojZaJm(form.kolicina_ulaz, form.jm)} ${formatirajJmLabel(form.jm)} (${formatBrojBHS(qtyZaPaket, 3, { minDecimale: 3 })} m³)${rnZaSinhronizaciju ? ` • ${rnZaSinhronizaciju}` : ' • Slobodan lager'}`,
            vrijeme: timeNow,
        });
        // Opcija B: Osvježi paket, OSTANI u otvorenom skočnom Fokus Prozoru i u Dodaj/Oduzmi modu!
        await fetchIzlaz(selectedIzlazId, { autoSelectEdit: true, keepEditItemId: editedId, fokusiraj: false });
        ucitajSveZapoocetePakete();
        setForm(f => ({ ...f, kolicina_ulaz: '' }));
        setTimeout(() => dimRefs.kolicina.current?.focus(), 80);
        toast.success(`✅ ${activeEditItem && updateMode === 'oduzmi' ? 'Oduzeto' : 'Dodano'} ${qtyZaPaket.toFixed(3)} m³ (${selectedIzlazId})!`);
    };

    const obrisiStavkuIzPaketa = async (item, e) => {
        e.stopPropagation();
        prikaziDialog({
            tip: 'upozorenje', naslov: 'Obriši iz paketa?',
            poruka: `Da li ste sigurni da želite OBRISATI stavku iz ovog paketa?\n(Sistem će automatski uskladiti i količinu na Radnom Nalogu ako je paket vezan za nalog!)`,
            confirmText: '🗑️ OBRIŠI', cancelText: '✕ ODUSTANI',
            onConfirm: async () => { 
                await supabase.from('paketi').delete().eq('id', item.id);
                const rnVeza = item.rn_id || (item.broj_veze && item.broj_veze !== 'SLOBODNA_ROBA' ? item.broj_veze : '');
                if (rnVeza && !item.je_nusproizvod) {
                    const { data: rnLatest } = await supabase.from('radni_nalozi').select('stavke_jsonb, tip_naloga').eq('id', rnVeza.toUpperCase()).maybeSingle();
                    if (rnLatest && Array.isArray(rnLatest.stavke_jsonb)) {
                        const isFazni = rnLatest.tip_naloga === 'FAZNI';
                        const mj = izracunajMjereRedaPaketa(item);
                        const azurirane = rnLatest.stavke_jsonb.map(st => {
                            const pripada = item.stavka_id ? st.id === item.stavka_id : st.naziv === item.naziv_proizvoda;
                            if (!pripada) return st;
                            const rnJm = String(st.jm_obracun || st.jm_unos || 'm3').toLowerCase();
                            const umanjenje = rnJm === 'kom' ? mj.kom : rnJm === 'm2' ? mj.m2 : rnJm === 'm1' ? mj.m1 : mj.m3;
                            if (isFazni) {
                                const cur = parseFloat(st.napravljeno_po_fazama?.[header.masina] || 0);
                                return { ...st, napravljeno_po_fazama: { ...(st.napravljeno_po_fazama || {}), [header.masina]: parseFloat(Math.max(0, cur - umanjenje).toFixed(4)) } };
                            }
                            const cur = parseFloat(st.napravljeno || 0);
                            return { ...st, napravljeno: parseFloat(Math.max(0, cur - umanjenje).toFixed(4)) };
                        });
                        await supabase.from('radni_nalozi').update({ stavke_jsonb: azurirane }).eq('id', rnVeza.toUpperCase());
                    }
                    if (String(radniNalog || '').toUpperCase() === rnVeza.toUpperCase()) {
                        await handleNalogSelect(rnVeza, { dodajUTablu: false });
                    }
                }
                fetchIzlaz(selectedIzlazId); 
                ucitajSveZapoocetePakete();
                zatvoriDialog(); 
            },
            onCancel: zatvoriDialog
        });
    };
    
    const zakljuciPaket = async (pid) => {
        if(izlazPackageItems.length === 0) {
            setActiveIzlazIds(p => p.filter(x => x !== pid));
            if (selectedIzlazId === pid) { setSelectedIzlazId(''); setDoradaModalOpen(false); setZadnjaDoradaAkcija(null); }
            return prikaziDialog({ tip: 'info', naslov: 'Prazno', poruka: `Prazan paket ${pid} je zatvoren i oslobođen.`, onCancel: zatvoriDialog });
        }
        prikaziDialog({
            tip: 'info', naslov: 'Zaključi Paket?',
            poruka: `ZAKLJUČITI paket ${pid}?`,
            confirmText: '🏁 ZAKLJUČI', cancelText: '✕ ODUSTANI',
            onConfirm: async () => {
                const stavkeZaPrint = [...izlazPackageItems];
                await supabase.from('paketi').update({ closed_at: new Date().toISOString() }).eq('paket_id', pid);
                await supabase.from('sistem_audit_log').insert([{ korisnik: user?.ime_prezime || 'Dorada', akcija: 'ZAKLJUČEN_PAKET', detalji: `Paket: ${pid} je uspješno zaključen na mašini ${header?.masina || 'Dorada'}.` }]);
                
                setActiveIzlazIds(p => p.filter(x => x !== pid));
                if (selectedIzlazId === pid) { setSelectedIzlazId(''); setIzlazPackageItems([]); setDoradaModalOpen(false); setZadnjaDoradaAkcija(null); }
                ucitajSveZapoocetePakete();
                if (radniNalogRef.current) {
                    handleNalogSelect(radniNalogRef.current, { dodajUTablu: false });
                }
                zatvoriDialog();

                prikaziDialog({
                    tip: 'uspjeh', naslov: 'Uspješno Zaključeno!',
                    poruka: `Paket uspješno zaključen!\n\nŽelite li odmah isprintati A5 deklaraciju za ovaj paket?`,
                    confirmText: '🖨️ DA, ŠTAMPAJ', cancelText: '✕ NE',
                    onConfirm: () => {
                        const paketRnZaPrint = stavkeZaPrint[0]?.rn_id || (stavkeZaPrint[0]?.broj_veze && stavkeZaPrint[0]?.broj_veze !== 'SLOBODNA_ROBA' ? stavkeZaPrint[0]?.broj_veze : '');
                        const stavkaNaloga = paketRnZaPrint ? rnStavke.find(s => s.id === stavkeZaPrint[0]?.stavka_id || s.naziv_proizvoda === stavkeZaPrint[0]?.naziv_proizvoda) : null;
                        if (paketRnZaPrint && stavkaNaloga && stavkaNaloga.isFazni) {
                            supabase.from('radni_nalozi').select('tehnologija_jsonb').eq('id', paketRnZaPrint).single().then(({data: rnDb}) => {
                                const teh = rnDb?.tehnologija_jsonb?.[stavkaNaloga.id] || [];
                                printFaznaDeklaracijaPaketa(pid, stavkeZaPrint, paketRnZaPrint, header.masina, teh);
                            });
                        } else { printDeklaracijaPaketa(pid, stavkeZaPrint, paketRnZaPrint || 'SLOBODNA_ROBA'); }
                        zatvoriDialog();
                    },
                    onCancel: zatvoriDialog
                });
            },
            onCancel: zatvoriDialog
        });
    };

    const otkaziPaket = (pid) => {
        prikaziDialog({
            tip: 'upozorenje', naslov: 'Ukloniti paket?',
            poruka: `Ukloniti paket ${pid} sa ekrana? (Ostat će u bazi kao Započet)`,
            confirmText: '🗑️ UKLONI', cancelText: '✕ ODUSTANI',
            onConfirm: () => { setActiveIzlazIds(p => p.filter(x => x !== pid)); setAktivniPaketiInfo(p => p.filter(x => x.id !== pid)); if(selectedIzlazId === pid) setSelectedIzlazId(''); zatvoriDialog(); },
            onCancel: zatvoriDialog
        });
    };

    const ulazM3 = useMemo(() => {
        const ukupnoPotroseno = Object.values(potrosenoUlazM3Map).reduce((s, val) => s + parseFloat(val || 0), 0);
        if (ukupnoPotroseno > 0) return ukupnoPotroseno.toFixed(3);
        return ulazneStavke.reduce((sum, p) => sum + parseFloat(p.kolicina_final || 0), 0).toFixed(3);
    }, [ulazneStavke, potrosenoUlazM3Map]);
    const izlazM3 = useMemo(() => izlazPackageItems.reduce((sum, p) => sum + parseFloat(p.kolicina_final || 0), 0).toFixed(3), [izlazPackageItems]);
    const trenutniDoradaPaketZbir = useMemo(() => sumirajStavkePaketa(izlazPackageItems), [izlazPackageItems]);

    const liveIzlazPreracunM3 = useMemo(() => {
        if (!form.kolicina_ulaz || isNaN(form.kolicina_ulaz)) return 0;
        const v = parseFloat(form.debljina) || 1;
        const s = parseFloat(form.sirina) || 1;
        const d = parseFloat(form.duzina) || 1;
        const unosKol = parseFloat(form.kolicina_ulaz);
        let komada = unosKol;
        if (form.jm === 'm3') komada = unosKol / ((v / 100) * (s / 100) * (d / 100));
        else if (form.jm === 'm2') komada = unosKol / ((s / 100) * (d / 100));
        else if (form.jm === 'm1') komada = unosKol / (d / 100);
        return (komada * (v / 100) * (s / 100) * (d / 100)).toFixed(3);
    }, [form.kolicina_ulaz, form.jm, form.debljina, form.sirina, form.duzina]);

    const zapocetiNaloziDetalji = useMemo(() => {
        return zapocetiNaloziIds.map(rnId => {
            const meta = aktivniNalozi.find(n => String(n.id || '').toUpperCase() === rnId) || {};
            const paketiZaNalog = aktivniPaketiInfo.filter(p => String(p.rnId || '').toUpperCase() === rnId);
            const otvorenoM3 = paketiZaNalog.reduce((s, p) => s + (parseFloat(p.m3) || 0), 0);
            const kupac = meta.kupac_naziv || paketiZaNalog[0]?.kupac || '';
            return {
                id: rnId,
                kupac,
                tip: meta.tip_naloga || 'OBIČNI',
                otvoreniPaketi: paketiZaNalog.length,
                otvorenoM3,
            };
        });
    }, [zapocetiNaloziIds, aktivniNalozi, aktivniPaketiInfo]);

    const prikazaniZapocetiPaketiDorada = useMemo(() => {
        if (!radniNalog || prikaziSvePaketeOverride) return aktivniPaketiInfo;
        const rnUpper = String(radniNalog).toUpperCase().trim();
        return aktivniPaketiInfo.filter(p => !p.rnId || p.rnId === 'SLOBODNA_ROBA' || String(p.rnId).toUpperCase().trim() === rnUpper);
    }, [aktivniPaketiInfo, radniNalog, prikaziSvePaketeOverride]);

    const skriveniPaketiDrugihNalogaDorada = Math.max(0, aktivniPaketiInfo.length - prikazaniZapocetiPaketiDorada.length);

    const aktivnaNormaDorada = useMemo(() => {
        if (paketRezim === 'SLOBODNO' || !radniNalog) return null;
        const uNovojDrugojDimenziji = !activeEditItem && izlazPackageItems.length > 0 && !form.rn_stavka_id && !form.naziv;
        if (uNovojDrugojDimenziji) return null;
        const stId = form.rn_stavka_id || activeEditItem?.stavka_id || (activeEditItem ? izlazPackageItems[0]?.stavka_id : null) || null;
        let rnSt = stId ? rnStavke.find(s => s.id === stId) : null;
        if (!rnSt && rnStavke.length > 0 && (form.naziv || activeEditItem?.naziv_proizvoda)) {
            rnSt = pronadjiStavkuNalogaZaDimenzijuDorada(rnStavke, {
                naziv: form.naziv || activeEditItem?.naziv_proizvoda,
                deb: form.debljina || activeEditItem?.debljina,
                sir: form.sirina || activeEditItem?.sirina,
                duz: form.duzina || activeEditItem?.duzina,
            });
        }
        if (!rnSt) return null;

        const deb = parseFloat(form.debljina || activeEditItem?.debljina || 0);
        const sir = parseFloat(form.sirina || activeEditItem?.sirina || 0);
        const duz = parseFloat(form.duzina || activeEditItem?.duzina || 0);
        const prikazJm = rnSt.jmUnos || rnSt.jm || 'm3';
        const narM3 = parseFloat(rnSt.narucenoM3 || 0);
        const napM3 = parseFloat(rnSt.napravljenoM3 || 0);
        const faliM3 = narM3 - napM3;

        const narPrikaz = parseFloat(rnSt.narucenoUnos || pretvoriM3UJedinicu(narM3, prikazJm, deb, sir, duz));
        const napPrikaz = pretvoriM3UJedinicu(napM3, prikazJm, deb, sir, duz);
        const faliPrikaz = narPrikaz - napPrikaz;

        const unosM3 = parseFloat(liveIzlazPreracunM3 || 0) || 0;
        const deltaM3 = unosM3 > 0 ? ((activeEditItem && updateMode === 'oduzmi') ? -unosM3 : unosM3) : 0;
        const poslijeNapM3 = Math.max(0, napM3 + deltaM3);
        const poslijeFaliM3 = narM3 - poslijeNapM3;
        const poslijeFaliPrikaz = narPrikaz - pretvoriM3UJedinicu(poslijeNapM3, prikazJm, deb, sir, duz);

        return {
            rnId: radniNalog,
            kupac: rnSt.kupac_naziv || '',
            prikazJm,
            narucenoPrikaz: narPrikaz,
            narucenoM3: narM3,
            napravljenoPrikaz: napPrikaz,
            napravljenoM3: napM3,
            faliPrikaz,
            faliM3,
            imaViska: faliM3 < -0.001,
            jeGotovo: faliM3 >= -0.001 && faliM3 <= 0.001,
            procenat: narM3 > 0 ? Math.min(100, Math.round((napM3 / narM3) * 100)) : 0,
            imaLiveUnos: unosM3 > 0,
            poslijeFaliM3,
            poslijeFaliPrikaz,
        };
    }, [paketRezim, form.rn_stavka_id, form.naziv, form.debljina, form.sirina, form.duzina, activeEditItem, izlazPackageItems, rnStavke, radniNalog, liveIzlazPreracunM3, updateMode]);
    const livePreracunM3 = useMemo(() => {
        if(!razduziKol || isNaN(razduziKol) || !razduziZapis) return 0;
        const unos = parseFloat(razduziKol);
        const v = parseFloat(razduziZapis.debljina) || 1; const s = parseFloat(razduziZapis.sirina) || 1; const d = parseFloat(razduziZapis.duzina) || 1;
        if (razduziJm === 'kom') return unos * (v/100) * (s/100) * (d/100); if (razduziJm === 'm2') return unos * (v/100); if (razduziJm === 'm1') return unos * (v/100) * (s/100); return unos;
    }, [razduziKol, razduziJm, razduziZapis]);

    const renderRadnikPolje = (polje) => {
        if (polje.id === 'operater') return <div className="h-full w-full min-w-0 bg-transparent text-theme-text font-black text-sm uppercase px-2 py-1 outline-none overflow-visible"><MasterSearch data={radniciList} poljaZaPretragu={['naziv']} value={operater} onSelect={r => handleOperaterChange(r.naziv)} placeholder="Odaberi operatera..." /></div>;
        if (polje.id === 'viljuskarista') return <div className="h-full w-full min-w-0 bg-transparent text-theme-text font-black text-sm uppercase px-2 py-1 outline-none overflow-visible"><MasterSearch data={radniciList} poljaZaPretragu={['naziv']} value={viljuskarista} onSelect={r => handleViljuskaristaChange(r.naziv)} placeholder="Odaberi viljuškaristu..." /></div>;
        return null;
    };

    if (!header?.masina) {
        return (
            <div className="p-4 max-w-2xl mx-auto space-y-6 font-bold animate-in fade-in">
                <MasterHeader header={header} setHeader={setHeader} onExit={onExit} color="text-amber-500" user={user} saas={saas} />
                <div className="bg-red-900/30 border-2 border-red-500 p-10 rounded-[2.5rem] text-center shadow-2xl mt-10">
                    <span className="text-6xl block mb-4 animate-bounce">⚠️</span>
                    <h2 className="text-2xl text-red-400 font-black uppercase tracking-widest">Mašina nije odabrana!</h2>
                </div>
            </div>
        );
    }
    
    return (
        <div className="p-4 max-w-7xl mx-auto space-y-6 animate-in fade-in font-bold" style={{ color: saas.ui.boja_slova }}>
            <PametniDialog {...dialog} />
            
            {razduziZapis && (
                <div className="fixed inset-0 z-[110] bg-black/80 flex items-center justify-center p-4 backdrop-blur-md animate-in fade-in">
                    <div className="bg-theme-card border border-red-500 p-6 rounded-[2.5rem] shadow-2xl max-w-sm w-full relative">
                        <button onClick={() => setRazduziZapis(null)} className="absolute top-4 right-4 bg-slate-800 text-slate-400 hover:text-theme-text hover:bg-red-500 w-8 h-8 rounded-box font-black flex items-center justify-center transition-all">✕</button>
                        <h3 className="text-red-400 font-black uppercase text-sm mb-4 border-b border-theme-border pb-3">Razduživanje Stavke</h3>
                        <div className="mb-4 text-xs text-slate-300">
                            <p className="mb-1">Paket: <b className="text-theme-text bg-slate-800 px-2 py-0.5 rounded">{razduziZapis.paket_id}</b></p>
                            <p className="mb-1">Proizvod: <b className="text-theme-text">{razduziZapis.naziv_proizvoda || 'Sirovina'} ({razduziZapis.debljina}x{razduziZapis.sirina}x{razduziZapis.duzina} cm)</b></p>
                            <p className="mt-2 text-[10px] uppercase text-slate-500">Trenutno stanje na ulazu:</p>
                            <p className="text-emerald-400 font-black text-2xl drop-shadow-[0_0_10px_rgba(16,185,129,0.3)]">{razduziZapis.kolicina_final} <span className="text-sm">m³</span></p>
                        </div>

                        <div className="flex bg-slate-800 p-1 rounded-xl mb-4 border border-theme-border">
                            <button onClick={() => { setRazduziMod('potroseno'); setRazduziKol(''); }} className={`flex-1 py-3 rounded-lg text-[10px] uppercase font-black transition-all ${razduziMod === 'potroseno' ? 'bg-red-600 text-white shadow-lg' : 'text-slate-400 hover:text-white hover:bg-slate-700'}`}>🔴 Potrošeno</button>
                            <button onClick={() => { setRazduziMod('ostalo'); setRazduziKol(''); }} className={`flex-1 py-3 rounded-lg text-[10px] uppercase font-black transition-all ${razduziMod === 'ostalo' ? 'bg-blue-600 text-white shadow-lg' : 'text-slate-400 hover:text-white hover:bg-slate-700'}`}>🔵 Ostalo</button>
                        </div>

                        <div className="mb-6">
                            <label className="text-[10px] text-slate-400 uppercase font-black mb-2 block text-center">Unesi količinu i odaberi mjeru</label>
                            <div className="flex gap-2 w-full items-center">
                                <input type="number" value={razduziKol} onChange={e => setRazduziKol(e.target.value)} placeholder="0" className={`flex-1 min-w-0 p-4 bg-theme-panel border-2 rounded-2xl text-center text-2xl text-theme-text font-black outline-none transition-all shadow-inner ${razduziMod === 'potroseno' ? 'border-red-500/50 focus:border-red-400 text-red-400' : 'border-blue-500/50 focus:border-blue-400 text-blue-400'}`} />
                                <select value={razduziJm} onChange={e => setRazduziJm(e.target.value)} className="w-24 shrink-0 p-4 bg-slate-800 rounded-2xl text-lg text-theme-text font-black outline-none border border-theme-border focus:border-emerald-500">
                                    <option value="kom">kom</option><option value="m3">m³</option><option value="m2">m²</option><option value="m1">m1</option>
                                </select>
                            </div>
                            {razduziKol && razduziJm !== 'm3' && (
                                <p className="text-center text-[10px] text-slate-400 mt-3 font-bold bg-slate-800 p-2 rounded-xl border border-theme-border">
                                    Preračunato: <span className="text-theme-text font-black text-xs">~{livePreracunM3.toFixed(3)} m³</span>
                                </p>
                            )}
                        </div>
                        <button onClick={potvrdiRazduzivanje} className="w-full py-4 bg-emerald-600 text-white font-black rounded-xl text-xs uppercase shadow-lg hover:bg-emerald-500 transition-all border border-emerald-400">✅ Potvrdi i Razduži</button>
                    </div>
                </div>
            )}

            <MasterHeader header={header} setHeader={setHeader} onExit={onExit} color="text-amber-500" user={user} modulIme="dorada" saas={saas} />

            {saas.isEditMode && (
                <div className="bg-black/60 p-6 rounded-2xl border-2 border-amber-500/50 mb-6 shadow-2xl">
                    <h3 className="text-amber-500 font-black uppercase text-sm mb-4">God Mode - Kontrole Dizajna</h3>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <label className="text-[10px] text-amber-500 uppercase font-black">Boja Pozadine (Kartice): <input type="color" value={saas.ui.boja_kartice} onChange={e => saas.setUi({...saas.ui, boja_kartice: e.target.value})} className="w-full h-10 mt-1 cursor-pointer rounded bg-transparent" /></label>
                        <label className="text-[10px] text-amber-500 uppercase font-black">Boja SVIH slova: <input type="color" value={saas.ui.boja_slova} onChange={e => saas.setUi({...saas.ui, boja_slova: e.target.value})} className="w-full h-10 mt-1 cursor-pointer rounded bg-transparent" /></label>
                        <label className="text-[10px] text-amber-500 uppercase font-black">Veličina naslova (px): <input type="number" value={saas.ui.velicina_naslova} onChange={e => saas.setUi({...saas.ui, velicina_naslova: e.target.value})} className="w-full p-2 mt-1 bg-black text-amber-400 font-mono rounded" /></label>
                        <label className="text-[10px] text-amber-500 uppercase font-black md:col-span-1">Naslov Ulaza: <input type="text" value={saas.ui.naslov_ulaz} onChange={e => saas.setUi({...saas.ui, naslov_ulaz: e.target.value})} className="w-full p-2 mt-1 bg-black text-amber-400 rounded" /></label>
                        <label className="text-[10px] text-amber-500 uppercase font-black md:col-span-2">Naslov Izlaza: <input type="text" value={saas.ui.naslov_izlaz} onChange={e => saas.setUi({...saas.ui, naslov_izlaz: e.target.value})} className="w-full p-2 mt-1 bg-black text-amber-400 rounded" /></label>
                    </div>
                </div>
            )}

            <h2 className="text-amber-500 text-center font-black tracking-widest uppercase text-xl mt-2 mb-6 drop-shadow-md">🔄 DORADA - ULAZ / IZLAZ (Dimenzije u cm)</h2>
            
            <div data-ds="team-section" className="flex flex-col md:flex-row gap-4 bg-theme-card/60 backdrop-blur-md p-4 rounded-2xl border border-theme-border/50 items-center justify-between shadow-lg relative z-[50]" style={{ backgroundColor: saas.ui.boja_kartice }}>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full flex-wrap overflow-visible">
                    {(saas.ui.polja_radnici || []).map((polje, index) => (
                        <div key={polje.id} style={{ zIndex: 60 - index }} className={`relative w-full flex flex-col sm:flex-row sm:items-center bg-black/40 rounded-xl border border-slate-800/50 p-3 overflow-visible transition-all ${saas.isEditMode ? 'border-dashed border-amber-500 bg-amber-900/20' : ''}`} draggable={saas.isEditMode} onDragStart={(e) => handleDragStart(e, index, 'polja_radnici')} onDragEnter={(e) => handleDragEnter(e, index)} onDragEnd={() => handleDrop('polja_radnici')} onDragOver={(e) => e.preventDefault()}>
                            {saas.isEditMode && (
                                <div className="absolute -top-3 -right-2 z-[60] flex gap-1">
                                    <span className="text-[10px] text-amber-500 bg-theme-card px-2 py-1 rounded-box cursor-move border border-amber-500/50 shadow-lg">☰ POMICANJE</span>
                                </div>
                            )}
                            <div className="flex-1 flex flex-col sm:flex-row sm:items-center w-full overflow-visible gap-2 sm:gap-0">
                                {saas.isEditMode ? (
                                    <input value={polje.label} onChange={(e) => updatePolje(index, 'label', e.target.value, 'polja_radnici')} className="w-full sm:w-24 bg-theme-card text-amber-400 p-1 rounded border border-amber-500/50 text-[8px] uppercase font-black shrink-0 mr-2" placeholder="Naslov..." />
                                ) : (
                                    polje.label && <label className="text-[8px] text-slate-500 uppercase sm:mx-2 whitespace-nowrap shrink-0 sm:w-28 overflow-hidden text-ellipsis mb-1 sm:mb-0">{polje.label}</label>
                                )}
                                <div className="w-full sm:flex-1 sm:border-l border-theme-border/50 sm:pl-2 relative overflow-visible">
                                    {renderRadnikPolje(polje)}
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            <div className="flex flex-col xl:flex-row gap-6 items-start relative z-10">
                
                {/* LIJEVA KOLONA - ULAZ */}
                <div className="w-full xl:w-1/2 flex flex-col gap-6">
                    <div className="bg-theme-card/80 backdrop-blur-md p-6 rounded-[2.5rem] border border-red-500/30 shadow-[0_0_20px_rgba(239,68,68,0.05)]" style={{ backgroundColor: saas.ui.boja_kartice }}>
                        <h3 className="text-red-500 font-black uppercase tracking-widest border-b border-red-500/20 pb-3 mb-5 flex items-center gap-2">
                            <span>📥</span> ULAZ - SIROVINA I NALOG
                        </h3>

                        <div className="relative font-black bg-blue-900/10 p-4 rounded-2xl border border-blue-500/20 mb-6 overflow-visible">
                            <div className="flex justify-between items-center mb-2 gap-2">
                                <label className="text-[10px] text-blue-400 uppercase font-black tracking-widest">📋 ZAPOČETI RADNI NALOZI ({zapocetiNaloziDetalji.length})</label>
                                {radniNalog && (
                                    <button
                                        type="button"
                                        onClick={() => { setRadniNalog(''); setTipNaloga(''); setRnStavke([]); setPredlozeniPaketi([]); }}
                                        className="text-[9px] text-sky-300 hover:text-white uppercase px-2.5 py-1 rounded-lg bg-sky-900/30 hover:bg-sky-600 font-black border border-sky-500/40 transition-all"
                                    >
                                        🆓 Poništi filter naloga
                                    </button>
                                )}
                            </div>
                            
                            <MasterSearch 
                                data={aktivniNalozi} 
                                poljaZaPretragu={['id', 'kupac_naziv']} 
                                value={nalogPretraga}
                                clearOnSelect={true}
                                onChange={(val) => setNalogPretraga(val)}
                                onSelect={(n) => handleNalogSelect(n.id)} 
                                onScanClick={() => {setScanTarget('nalog'); setIsScanning(true);}} 
                                placeholder="+ Dodaj radni nalog u rad (broj, kupac ili sken)..."
                                renderItem={(n) => {
                                    const vecDodat = zapocetiNaloziIds.includes(String(n.id || '').toUpperCase());
                                    return (
                                        <div className="flex items-center justify-between gap-2">
                                            <div>
                                                <div className="text-xs font-black text-theme-text">{n.id}</div>
                                                <div className="text-[10px] text-slate-400 mt-0.5">{n.kupac_naziv} | <span className="text-amber-400">{n.status}</span></div>
                                            </div>
                                            {vecDodat && <span className="text-[9px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 font-black uppercase shrink-0">✓ U radu</span>}
                                        </div>
                                    );
                                }}
                            />

                            {/* PLOČICE ZAPOČETIH RADNIH NALOGA U DORADI */}
                            <div data-testid="dorada-zapoceti-nalozi-grid" className="mt-3 space-y-2">
                                {zapocetiNaloziDetalji.length === 0 ? (
                                    <div className="p-3 rounded-xl border border-dashed border-blue-500/25 text-center text-[10px] text-slate-400 font-bold">
                                        Nema dodanih radnih naloga na tabli. Pretražite iznad za dodavanje jednog ili više naloga, ili radite pakete bez naloga.
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        {zapocetiNaloziDetalji.map(n => {
                                            const isAktivanRn = String(radniNalog || '').toUpperCase() === n.id;
                                            return (
                                                <div
                                                    key={n.id}
                                                    data-testid={`dorada-rn-tile-${n.id}`}
                                                    onClick={() => {
                                                        if (isAktivanRn) {
                                                            setRadniNalog('');
                                                            setTipNaloga('');
                                                            setRnStavke([]);
                                                            setPredlozeniPaketi([]);
                                                        } else {
                                                            handleNalogSelect(n.id);
                                                        }
                                                    }}
                                                    className={`cursor-pointer p-3 rounded-xl border-2 transition-all shadow-sm flex flex-col justify-between gap-1.5 ${
                                                        isAktivanRn
                                                            ? 'bg-blue-600/25 border-blue-400 shadow-[0_0_15px_rgba(59,130,246,0.3)]'
                                                            : 'bg-theme-panel border-theme-border hover:border-blue-400/60'
                                                    }`}
                                                >
                                                    <div className="flex items-start justify-between gap-1.5">
                                                        <div className="min-w-0">
                                                            <div className="text-xs font-black font-mono text-theme-text truncate flex items-center gap-1.5">
                                                                <span className={`w-2 h-2 rounded-full shrink-0 ${isAktivanRn ? 'bg-blue-400 animate-pulse' : 'bg-slate-500'}`} />
                                                                {n.id}
                                                            </div>
                                                            <div className="text-[10px] font-black text-amber-400 truncate mt-0.5">
                                                                {n.kupac || 'Kupac'}
                                                            </div>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            data-testid={`dorada-rn-remove-${n.id}`}
                                                            onClick={(e) => izbaciIzZapocetihNaloga(n.id, e)}
                                                            title="Izbaci nalog sa radne table (možeš ga ponovo dodati bilo kad)"
                                                            className="w-6 h-6 rounded-lg bg-red-500/15 hover:bg-red-600 text-red-400 hover:text-white border border-red-500/30 text-[10px] font-black flex items-center justify-center shrink-0 transition-colors"
                                                        >
                                                            ✕
                                                        </button>
                                                    </div>
                                                    <div className="flex items-center justify-between text-[9px] font-black uppercase pt-1 border-t border-theme-border/60">
                                                        <span className={isAktivanRn ? 'text-blue-300' : 'text-theme-muted'}>
                                                            {isAktivanRn ? '✓ Aktivan filter' : 'Klikni za fokus'}
                                                        </span>
                                                        <span className={n.otvoreniPaketi > 0 ? 'text-emerald-400 font-mono' : 'text-theme-muted'}>
                                                            📦 {n.otvoreniPaketi} otv.{n.otvorenoM3 > 0 ? ` (${formatBrojBHS(n.otvorenoM3, 3, { minDecimale: 3 })} m³)` : ''}
                                                        </span>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                            
                            {rnStavke.length > 0 && (
                                <div className="mt-3 space-y-2 border-t border-blue-500/20 pt-3 max-h-[340px] overflow-y-auto pr-2 custom-scrollbar">
                                    <span className="text-[9px] text-blue-300 uppercase font-black block mb-2 tracking-widest opacity-80">Stavke na nalogu (Klikni za otvaranje paketa / izradu):</span>
                                    {rnStavke.map(s => {
                                        const preostalo = s.naruceno - s.napravljeno;
                                        let pM3 = 0, pKom = 0;
                                        if (preostalo > 0) {
                                            if (s.jm === 'm3') { pM3 = preostalo; pKom = s.vol1kom > 0 ? Math.ceil(preostalo / s.vol1kom) : 0; }
                                            else if (s.jm === 'kom') { pKom = preostalo; pM3 = preostalo * s.vol1kom; }
                                            else { pM3 = preostalo; }
                                        }
                                        const otvoreniZaStavku = dohvatiOtvorenePaketeStavkeDorada(s);
                                        const otvoreniUpper = new Set(otvoreniZaStavku.map(pid => String(pid).toUpperCase().trim()));
                                        const zatvoreniZaStavku = (s.paketiIds || []).filter(pid => !otvoreniUpper.has(String(pid).toUpperCase().trim()));
                                        return (
                                        <div
                                            key={s.id}
                                            data-testid={`dorada-rn-stavka-card-${s.id}`}
                                            onClick={() => klikNaStavkuNalogaDorada(s)}
                                            className={`flex flex-col p-3 rounded-xl cursor-pointer transition-all border group ${
                                                otvoreniZaStavku.length > 0
                                                    ? 'bg-emerald-950/25 border-emerald-500/50 hover:border-emerald-400'
                                                    : 'bg-slate-800/80 border-theme-border/50 hover:border-blue-400'
                                            }`}
                                        >
                                            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-2">
                                                <div className="min-w-0 flex-1">
                                                    <div className="text-xs text-theme-text font-black truncate">{s.dimenzije ? `${s.dimenzije} cm | ` : ''}{s.naziv_proizvoda}</div>
                                                    <div className="text-[10px] text-slate-400 mt-1 font-bold">
                                                        {s.isFazni ? <span className="text-amber-400 bg-amber-900/30 px-2 py-0.5 rounded mr-2">FAZA: {header.masina}</span> : ''}
                                                        ŠIFRA: {s.sifra_proizvoda}
                                                    </div>

                                                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                                        {otvoreniZaStavku.map(pid => (
                                                            <button
                                                                key={pid}
                                                                type="button"
                                                                data-testid={`dorada-rn-stavka-open-pkg-${pid}`}
                                                                onClick={(e) => { e.stopPropagation(); klikNaStavkuNalogaDorada(s, { ciljniPaketId: pid }); }}
                                                                className="px-2 py-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/50 text-[9px] font-black font-mono transition-colors flex items-center gap-1"
                                                                title={`Otvori započeti izlazni paket ${pid}`}
                                                            >
                                                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                                                📦 OTVORI {pid}
                                                            </button>
                                                        ))}
                                                        <button
                                                            type="button"
                                                            data-testid={`dorada-rn-stavka-new-pkg-${s.id}`}
                                                            onClick={(e) => { e.stopPropagation(); klikNaStavkuNalogaDorada(s, { forsirajNoviPaket: true }); }}
                                                            className="px-2 py-1 rounded-lg bg-blue-500/20 hover:bg-blue-600 text-blue-300 hover:text-white border border-blue-400/40 text-[9px] font-black uppercase transition-colors"
                                                            title="Započni novi izlazni paket za ovu stavku radnog naloga"
                                                        >
                                                            + Novi paket
                                                        </button>
                                                    </div>

                                                    {zatvoreniZaStavku.length > 0 && (
                                                        <div className="mt-1.5 text-[9px] font-black text-slate-400 bg-black/20 px-2 py-1 rounded-lg border border-theme-border/50 break-words">
                                                            🏁 ZAKLJUČENI: <span className="text-amber-400 font-mono">{zatvoreniZaStavku.join(', ')}</span>
                                                        </div>
                                                    )}
                                                </div>
                                                <div className="text-right bg-theme-card/50 p-2 rounded-lg border border-theme-border/50 group-hover:border-blue-400 transition-colors w-full md:w-auto shrink-0">
                                                    <div className={`text-xs font-black ${preostalo > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>Preostalo: {preostalo > 0 ? `${pM3.toFixed(3)} m³` : 'GOTOVO ✅'}</div>
                                                </div>
                                            </div>
                                            
                                            {s.skica_url && (
                                                <div className="mt-3 pt-3 border-t border-blue-500/20">
                                                    <button onClick={(e) => { e.stopPropagation(); window.open(s.skica_url, '_blank'); }} className="text-[9px] bg-blue-500/20 text-blue-400 px-4 py-2 rounded-lg border border-blue-500/30 flex items-center gap-2 hover:bg-blue-600 hover:text-white transition-colors font-black uppercase tracking-widest w-full justify-center shadow-sm">
                                                        📎 Prikaz Skice / PDF-a
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    )})}
                                </div>
                            )}
                        </div>

                        <div ref={ulazSearchRef} className="relative font-black z-[60]">
                            <label className={`text-[10px] uppercase text-red-500 block mb-2 tracking-widest text-center`} style={{ fontSize: `${saas.ui.velicina_naslova}px` }}>{saas.ui.naslov_ulaz}</label>
                            <div data-ds="dropdown-field" className="flex bg-theme-panel border-2 border-red-500/50 rounded-2xl overflow-hidden shadow-inner focus-within:border-red-500 relative z-10">
                                <input
                                    type="text"
                                    data-ds="dropdown-input"
                                    value={ulazScan}
                                    onFocus={() => setUlazDropdownOpen(true)}
                                    onClick={() => setUlazDropdownOpen(true)}
                                    onChange={(e) => handleUlazInput(e.target.value)}
                                    onKeyDown={handleUlazKeyDown}
                                    placeholder="SKENIRAJ ILI PRETRAŽI NEISPORUČENI PAKET (ID, PROIZVOD, DIM, RN)..."
                                    autoComplete="off"
                                    className="flex-1 p-5 bg-transparent text-center text-theme-text outline-none uppercase text-sm sm:text-base font-black min-w-0"
                                />
                                <button
                                    type="button"
                                    onClick={() => setUlazDropdownOpen((v) => !v)}
                                    title="Prikaži / sakrij listu neisporučenih paketa"
                                    className="px-4 bg-theme-card/60 text-theme-muted hover:text-theme-text transition-all text-sm font-black border-l border-red-500/25 shrink-0"
                                >
                                    {ulazDropdownOpen ? '▲' : '▼'}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setUlazDropdownOpen(false); setScanTarget('ulaz'); setIsScanning(true); }}
                                    className="px-6 bg-red-600/30 text-red-400 font-bold hover:bg-red-500 hover:text-white transition-all text-2xl border-l border-red-500/50 shrink-0 backdrop-blur-sm"
                                >
                                    📷
                                </button>
                            </div>

                            {ulazDropdownOpen && (
                                <div
                                    data-ds="dropdown-menu"
                                    data-testid="dorada-ulaz-dropdown"
                                    className="absolute left-0 right-0 top-[calc(100%+8px)] z-[300] bg-theme-card border-2 border-red-500/50 rounded-2xl shadow-[0_25px_60px_rgba(0,0,0,0.65)] overflow-hidden animate-in fade-in slide-in-from-top-1"
                                >
                                    <div className="px-4 py-2.5 bg-theme-panel/90 border-b border-theme-border flex items-center justify-between gap-2 text-[10px] font-black uppercase tracking-wider">
                                        <span className="text-red-400">
                                            📦 Neisporučeni paketi na stanju ({filtriraniUlazPaketi.length})
                                        </span>
                                        <span className="text-theme-muted hidden sm:inline">
                                            ↑↓ navigacija • Enter ili klik za odabir
                                        </span>
                                    </div>

                                    <div className="max-h-72 overflow-y-auto custom-scrollbar divide-y divide-theme-border/60">
                                        {ucitavamUlazPakete ? (
                                            <div className="p-6 text-center text-xs text-theme-muted font-bold uppercase animate-pulse">
                                                Učitavam dostupne pakete...
                                            </div>
                                        ) : prikazaniUlazPaketi.length === 0 ? (
                                            <div className="p-6 text-center text-xs text-theme-muted italic">
                                                Nema neisporučenih paketa za upit „{ulazScan}“.
                                            </div>
                                        ) : (
                                            prikazaniUlazPaketi.map((p, idx) => {
                                                const isHl = idx === ulazHighlightIdx;
                                                const vecUcitan = activeUlazIds.includes(p.paket_id);
                                                return (
                                                    <div
                                                        key={p.paket_id}
                                                        data-ds="dropdown-item"
                                                        data-ds-selected={isHl ? 'true' : 'false'}
                                                        onMouseDown={(e) => { e.preventDefault(); odaberiUlazIzDropDowna(p); }}
                                                        onMouseEnter={() => setUlazHighlightIdx(idx)}
                                                        className={`px-4 py-3 cursor-pointer transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-left ${
                                                            isHl
                                                                ? 'bg-red-600/20 border-l-4 border-l-red-500'
                                                                : 'hover:bg-theme-panel/80 border-l-4 border-l-transparent'
                                                        }`}
                                                    >
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                <span className="text-sm font-black text-theme-text font-mono">{p.paket_id}</span>
                                                                {vecUcitan && (
                                                                    <span className="text-[9px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 font-black uppercase">
                                                                        ✓ Već učitan
                                                                    </span>
                                                                )}
                                                                {p.paket_id.endsWith('-R') && (
                                                                    <span className="text-[9px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/40 font-black uppercase">
                                                                        Reklamacija
                                                                    </span>
                                                                )}
                                                                {p.stavke > 1 && (
                                                                    <span className="text-[9px] px-2 py-0.5 rounded-md bg-theme-panel text-theme-muted border border-theme-border font-bold">
                                                                        {p.stavke} stavki
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="text-xs font-bold text-theme-text/90 truncate mt-0.5">
                                                                {p.naziv_proizvoda}
                                                            </div>
                                                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-theme-muted font-bold mt-1">
                                                                {p.dimenzija && <span className="text-sky-400">📐 {p.dimenzija}</span>}
                                                                {p.masina && <span>⚙️ {p.masina}</span>}
                                                                {p.broj_veze && p.broj_veze !== 'SLOBODNA_ROBA' && (
                                                                    <span className="text-amber-400">📋 {p.broj_veze}</span>
                                                                )}
                                                            </div>
                                                        </div>
                                                        <div className="sm:text-right shrink-0 flex sm:flex-col items-baseline sm:items-end gap-2 sm:gap-0.5">
                                                            {p.jmTekst && (
                                                                <span className="text-xs font-black text-amber-400">{p.jmTekst}</span>
                                                            )}
                                                            <span className="text-sm font-black text-emerald-400">{p.ukupnoM3.toFixed(3)} m³</span>
                                                        </div>
                                                    </div>
                                                );
                                            })
                                        )}
                                    </div>

                                    {filtriraniUlazPaketi.length > prikazaniUlazPaketi.length && (
                                        <div className="px-4 py-2 bg-theme-panel/90 border-t border-theme-border text-center text-[10px] text-theme-muted font-bold uppercase">
                                            Prikazano {prikazaniUlazPaketi.length} od {filtriraniUlazPaketi.length} paketa — nastavite pisati za precizniji filter
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        {predlozeniPaketi.length > 0 && (
                            <div className="mt-4 bg-red-900/10 border border-red-500/20 p-5 rounded-2xl shadow-inner animate-in fade-in">
                                <span className="text-[9px] text-red-400 uppercase font-black mb-4 block opacity-80 tracking-widest flex items-center gap-2">
                                    🪵 Dostupna sirovina {radniNalog ? `iz naloga ${radniNalog}` : 'za ovu fazu'}:
                                </span>
                                <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                                    {Object.values(predlozeniPaketi.filter(p => !activeUlazIds.includes(p.paket_id)).reduce((acc, curr) => {
                                        if (!acc[curr.paket_id]) {
                                            acc[curr.paket_id] = { id: curr.paket_id, dimenzija: `${curr.debljina}x${curr.sirina}x${curr.duzina} cm`, proizvod: curr.naziv_proizvoda, m3: 0, stavke: 0 };
                                        }
                                        acc[curr.paket_id].m3 += parseFloat(curr.kolicina_final || 0);
                                        acc[curr.paket_id].stavke += 1;
                                        return acc;
                                    }, {})).map(p => (
                                        <div key={p.id} onClick={() => processUlaz(p.id)} className="cursor-pointer flex flex-col p-4 rounded-xl border-2 border-slate-700 bg-slate-800/80 hover:border-red-500 hover:bg-slate-800 transition-all shadow-md group relative overflow-hidden">
                                            <div className="flex justify-between items-start mb-2 relative z-10">
                                                <span className="text-sm font-black text-theme-text group-hover:text-red-400 transition-colors">{p.id}</span>
                                                <span className="text-[9px] bg-black/40 px-2 py-0.5 rounded border border-white/5 text-slate-400 font-bold">{p.stavke} st</span>
                                            </div>
                                            <div className="text-[10px] font-black mb-1 line-clamp-1 relative z-10 text-slate-300">{p.dimenzija}</div>
                                            <div className="text-[9px] font-bold line-clamp-1 relative z-10 text-slate-500">{p.proizvod}</div>
                                            <div className="text-right mt-auto pt-2 text-[10px] font-black uppercase tracking-widest relative z-10 border-t border-slate-700 text-slate-400 group-hover:border-red-500/30 transition-colors">
                                                Stanje: <span className="text-red-400 text-sm ml-1">{p.m3.toFixed(3)} m³</span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {activeUlazIds.length > 0 && (
                            <div className="flex gap-2 flex-wrap mt-4">
                                {activeUlazIds.map(id => (
                                    <div key={id} className="bg-red-900/30 border border-red-500 text-red-400 px-3 py-2 rounded-xl text-xs font-black uppercase flex items-center gap-2 shadow-lg">
                                        {id} <button onClick={() => ukloniIzAktivnihUlaza(id)} className="hover:text-white bg-red-500/20 w-5 h-5 flex items-center justify-center rounded-box ml-1">✕</button>
                                    </div>
                                ))}
                            </div>
                        )}

                        {ulazneStavke.length > 0 && (
                            <div className="mt-4 border-t border-theme-border/50 pt-4 animate-in fade-in">
                                <h4 className="text-[9px] text-slate-500 uppercase font-black mb-3 tracking-widest">Sadržaj učitanih paketa (Klikni za razduživanje):</h4>
                                <div className="space-y-2 max-h-60 overflow-y-auto pr-1 custom-scrollbar">
                                    {ulazneStavke.map(s => (
                                        <div key={s.id} onClick={() => { setRazduziZapis(s); setRazduziMod('potroseno'); setRazduziKol(''); setRazduziJm('kom'); }} className="p-3 bg-slate-800/50 border border-theme-border/50 rounded-xl flex justify-between items-center cursor-pointer hover:border-red-500 hover:bg-slate-800 transition-all shadow-sm">
                                            <div>
                                                <p className="text-theme-text text-xs font-black">{s.naziv_proizvoda || `Paket ${s.paket_id}`}</p>
                                                <p className="text-[9px] text-slate-400 mt-1">Paket: {s.paket_id} | Dim: {s.debljina}x{s.sirina}x{s.duzina} cm {s.kolicina_ulaz ? `| ${s.kolicina_ulaz} ${s.jm || 'kom'}` : ''}</p>
                                            </div>
                                            <div className="text-right">
                                                <div className="text-red-400 font-black text-lg">{s.kolicina_final} m³</div>
                                                <p className="text-[8px] text-slate-500 uppercase mt-1">Klikni za unos potrošnje 👆</p>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* DESNA KOLONA - IZLAZ */}
                <div className="w-full xl:w-1/2 flex flex-col gap-6">
                    <div className="bg-theme-card/80 backdrop-blur-md p-6 rounded-[2.5rem] border border-emerald-500/30 shadow-[0_0_20px_rgba(16,185,129,0.05)]" style={{ backgroundColor: saas.ui.boja_kartice }}>
                        <h3 className="text-emerald-500 font-black uppercase tracking-widest border-b border-emerald-500/20 pb-3 mb-5 flex items-center gap-2">
                            <span>📤</span> IZLAZ - GOTOV PROIZVOD
                        </h3>

                        <div>
                            <label className="text-[9px] text-theme-muted uppercase block mb-2 font-black tracking-widest text-center" style={{ color: saas.ui.boja_teksta_izlaz, fontSize: `${saas.ui.velicina_naslova}px` }}>{saas.ui.naslov_izlaz}</label>
                            <div className={`flex bg-theme-panel border-2 rounded-2xl overflow-hidden shadow-inner focus-within:shadow-[inset_0_0_20px_rgba(0,0,0,0.5)] transition-all h-16 ${saas.isEditMode ? 'border-amber-500/50 opacity-50 pointer-events-none' : 'border-emerald-900/50 focus-within:border-emerald-500'}`}>
                                <input type="text" value={izlazScan} onChange={e => handleIzlazInput(e.target.value)} onKeyDown={e => { if(e.key === 'Enter') handleIzlazInput(izlazScan, true) }} className="flex-1 px-6 bg-transparent text-xl md:text-xl text-center text-theme-text outline-none uppercase font-black placeholder:text-theme-muted/30 tracking-widest" placeholder="SKENIRAJ GOTOV PAKET..." />
                                <button onClick={() => {setScanTarget('izlaz'); setIsScanning(true);}} className="px-6 bg-emerald-900/30 text-emerald-500 border-l border-emerald-900/50 hover:bg-emerald-600 hover:text-white font-black transition-colors text-xl flex items-center justify-center">📷</button>
                            </div>
                        </div>

                        <div className="flex-1 bg-theme-panel/50 border border-theme-border rounded-xl p-4 flex flex-col mt-4">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                                <label className="text-[9px] uppercase font-black tracking-widest flex items-center gap-2 text-emerald-400 flex-wrap">
                                    <span>📦 Započeti izlazni paketi:</span>
                                    {radniNalog && !prikaziSvePaketeOverride ? (
                                        <span className="px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/40 text-[9px] font-black">
                                            📋 {radniNalog} + 🆓 Bez naloga ({prikazaniZapocetiPaketiDorada.length})
                                        </span>
                                    ) : (
                                        <span className="px-2 py-0.5 rounded-full bg-theme-card text-emerald-400 border border-theme-border text-[9px] font-black">
                                            Svi otvoreni ({aktivniPaketiInfo.length})
                                        </span>
                                    )}
                                </label>
                                {radniNalog && (skriveniPaketiDrugihNalogaDorada > 0 || prikaziSvePaketeOverride) && (
                                    <button
                                        type="button"
                                        onClick={() => setPrikaziSvePaketeOverride(v => !v)}
                                        className="text-[9px] font-black uppercase px-2.5 py-1 rounded-lg bg-theme-card border border-theme-border text-theme-muted hover:text-theme-text transition-colors"
                                    >
                                        {prikaziSvePaketeOverride ? `Vrati filter (${radniNalog} + Bez RN)` : `👁️ Ostali nalozi (+${skriveniPaketiDrugihNalogaDorada})`}
                                    </button>
                                )}
                            </div>
                            
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
                                {prikazaniZapocetiPaketiDorada.length === 0 && (
                                    <div className="col-span-full text-xs text-slate-500 italic border border-dashed border-theme-border p-4 rounded-xl w-full text-center">
                                        {radniNalog
                                            ? `Nema započetih paketa za nalog ${radniNalog} niti slobodnih paketa bez naloga.`
                                            : 'Nema započetih paketa na ovoj mašini...'}
                                    </div>
                                )}
                                {prikazaniZapocetiPaketiDorada.map(p => {
                                    const isSel = selectedIzlazId === p.id;
                                    const nf = p.normaInfo;
                                    const nfJmLbl = nf ? formatirajJmLabel(nf.prikazJm) : '';
                                    return (
                                    <div
                                        key={p.id}
                                        data-ds="pkg-card"
                                        data-testid={`dorada-open-pkg-tile-${p.id}`}
                                        data-ds-selected={isSel ? 'true' : 'false'}
                                        onClick={() => {
                                            setSelectedIzlazId(p.id);
                                            setZadnjaDoradaAkcija(null);
                                            setPrikaziStavkeUDoradi(false);
                                            setDoradaModalOpen(true);
                                            fetchIzlaz(p.id, { autoSelectEdit: true, fokusiraj: true });
                                        }}
                                        className={`cursor-pointer flex flex-col p-4 rounded-xl border-2 transition-all shadow-md group relative overflow-hidden ${isSel ? 'bg-emerald-600 border-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.5)] scale-[1.02] z-10' : 'bg-slate-800 border-theme-border hover:border-emerald-500/60'}`}
                                    >
                                        <div className="flex justify-between items-start gap-1 mb-1.5 relative z-10">
                                            <span data-ds="pkg-title" className={`text-lg font-black font-mono truncate ${isSel ? 'text-white' : 'text-theme-text'}`}>{p.id}</span>
                                            <div className="flex items-center gap-1 shrink-0">
                                                <span className="text-[9px] bg-black/30 px-2 py-0.5 rounded border border-white/10 text-slate-300 font-bold">{p.stavke} st</span>
                                                <button onClick={(e) => { e.stopPropagation(); otkaziPaket(p.id); }} className={`w-6 h-6 flex items-center justify-center rounded-md font-black text-[10px] transition-all ${isSel ? 'bg-white/20 text-white hover:bg-white/40' : 'bg-red-900/40 text-red-400 hover:bg-red-500 hover:text-white'}`} title="Skloni sa ekrana">✕</button>
                                            </div>
                                        </div>
                                        {p.rnId ? (
                                            <div className={`text-[9px] font-black uppercase truncate mb-1 ${isSel ? 'text-amber-200' : 'text-purple-400'}`}>
                                                📋 {p.rnId}{p.kupac ? ` • ${p.kupac}` : ''}
                                            </div>
                                        ) : (
                                            <div className={`text-[9px] font-black uppercase truncate mb-1 ${isSel ? 'text-sky-100' : 'text-sky-400'}`}>
                                                🆓 Bez radnog naloga (Slobodan lager)
                                            </div>
                                        )}
                                        <div data-ds="pkg-sub" className={`text-[11px] font-black mb-0.5 line-clamp-1 relative z-10 ${isSel ? 'text-white/95' : 'text-emerald-400'}`}>{p.dimenzija}</div>
                                        <div data-ds="pkg-sub" className={`text-[10px] font-bold line-clamp-1 mb-2 relative z-10 ${isSel ? 'text-white/80' : 'text-slate-400'}`}>{p.proizvod}</div>

                                        {nf && (
                                            <div className={`mb-2 p-2 rounded-lg border text-[10px] space-y-1 ${isSel ? 'bg-black/30 border-white/20 text-white' : 'bg-theme-card/80 border-theme-border text-theme-text'}`}>
                                                <div className="flex justify-between items-center gap-1">
                                                    <span className={isSel ? 'text-white/75 font-bold' : 'text-theme-muted font-bold'}>Naručeno:</span>
                                                    <span className="font-black font-mono">
                                                        {formatirajBrojZaJm(nf.narucenoPrikaz, nf.prikazJm)} {nfJmLbl}
                                                        {nf.prikazJm !== 'm3' && <span className="opacity-75"> ({formatBrojBHS(nf.narucenoM3, 3, { minDecimale: 3 })} m³)</span>}
                                                    </span>
                                                </div>
                                                <div className="flex justify-between items-center gap-1">
                                                    <span className={isSel ? 'text-white/75 font-bold' : 'text-theme-muted font-bold'}>Još fali:</span>
                                                    {nf.imaViska ? (
                                                        <span className={`font-black font-mono ${isSel ? 'text-red-200' : 'text-red-400'}`}>
                                                            VIŠAK +{formatirajBrojZaJm(Math.abs(nf.faliPrikaz), nf.prikazJm)} {nfJmLbl}
                                                        </span>
                                                    ) : nf.jeGotovo ? (
                                                        <span className={`font-black ${isSel ? 'text-emerald-200' : 'text-emerald-400'}`}>GOTOVO ✅</span>
                                                    ) : (
                                                        <span className={`font-black font-mono ${isSel ? 'text-amber-200' : 'text-amber-400'}`}>
                                                            {formatirajBrojZaJm(Math.max(0, nf.faliPrikaz), nf.prikazJm)} {nfJmLbl}
                                                            {nf.prikazJm !== 'm3' && <span className="opacity-80"> ({formatBrojBHS(Math.max(0, nf.faliM3), 3, { minDecimale: 3 })} m³)</span>}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="w-full h-1.5 rounded-full bg-black/40 overflow-hidden">
                                                    <div
                                                        className={`h-full transition-all ${nf.imaViska ? 'bg-red-400' : nf.jeGotovo ? 'bg-emerald-400' : 'bg-amber-400'}`}
                                                        style={{ width: `${Math.min(100, Math.max(0, nf.procenat))}%` }}
                                                    />
                                                </div>
                                            </div>
                                        )}

                                        <div data-ds="pkg-total" className={`mt-auto pt-2 text-[10px] font-black uppercase relative z-10 border-t flex items-center justify-between gap-2 ${isSel ? 'border-white/20 text-white/90' : 'border-slate-700 text-slate-400'}`}>
                                            <span className={`text-[9px] ${isSel ? 'text-white' : 'text-emerald-400 group-hover:underline'}`}>
                                                {isSel && doradaModalOpen ? '✏️ Otvoren prozor' : '➕/➖ Klikni za rad'}
                                            </span>
                                            <span>Paket: <span className={isSel ? 'text-white text-sm font-mono' : 'text-emerald-400 text-sm font-mono'}>{formatBrojBHS(p.m3, 3, { minDecimale: 3 })} m³</span></span>
                                        </div>
                                    </div>
                                    );
                                })}
                            </div>

                            {selectedIzlazId && !doradaModalOpen && (
                                <div className="mt-4 p-3.5 rounded-xl bg-emerald-950/30 border border-emerald-500/40 flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                        <span className="text-[9px] font-black uppercase text-emerald-400 block">Aktivni izlazni paket</span>
                                        <span className="text-xs font-black text-theme-text font-mono">
                                            {selectedIzlazId} • {formatBrojBHS(trenutniDoradaPaketZbir.ukupnoM3, 3, { minDecimale: 3 })} m³
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => { setDoradaModalOpen(true); setTimeout(() => dimRefs.kolicina.current?.focus(), 100); }}
                                            className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black uppercase shadow"
                                        >
                                            ✏️ Otvori prozor paketa
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => zakljuciPaket(selectedIzlazId)}
                                            className="px-3 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-[10px] font-black uppercase shadow"
                                        >
                                            🏁 Zaključi
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* 🚀 SKOČNI FOKUS PROZOR DORADE (0 SKROLANJA NA TELEFONU, OSTAJE OTVOREN PO OPCIJI B) */}
                            {selectedIzlazId && doradaModalOpen && typeof document !== 'undefined' && createPortal(
                                <div
                                    data-testid="dorada-fokus-modal"
                                    onClick={(e) => { if (e.target === e.currentTarget) setDoradaModalOpen(false); }}
                                    className="fixed inset-0 z-[1200] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150"
                                >
                                    <div
                                        id="package-form-area"
                                        className="bg-theme-card text-theme-text w-full max-w-[480px] max-h-[calc(100dvh-1rem)] sm:max-h-[92dvh] rounded-2xl sm:rounded-3xl border-2 border-emerald-500/60 shadow-2xl flex flex-col overflow-hidden"
                                        style={{ backgroundColor: saas.ui.boja_kartice && saas.ui.boja_kartice !== '#1e293b' ? saas.ui.boja_kartice : undefined }}
                                    >
                                        {/* 1. GORNJA FIKSNA TRAKA (SHRINK-0) */}
                                        <div className="shrink-0 px-3.5 py-2.5 bg-theme-panel border-b border-theme-border flex items-center justify-between gap-2">
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                                                    <span className="text-sm sm:text-base font-black uppercase text-theme-text font-mono truncate">
                                                        📤 {selectedIzlazId}
                                                    </span>
                                                    <span className="text-[9px] px-2 py-0.5 rounded-full border bg-emerald-500/15 text-emerald-400 border-emerald-500/40 font-black uppercase">
                                                        {trenutniDoradaPaketZbir.brojStavki === 0 ? '✨ Novi' : `${trenutniDoradaPaketZbir.brojStavki} st.`}
                                                    </span>
                                                </div>
                                                <div className="text-[10px] font-black uppercase truncate">
                                                    <span className="text-amber-400">⚙️ {header.masina}</span>
                                                    {paketRezim === 'RN' && radniNalog ? (
                                                        <span className="text-blue-300"> • 📋 Za nalog: {radniNalog}</span>
                                                    ) : (
                                                        <span className="text-sky-400"> • 🆓 Slobodan paket (Bez RN)</span>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                <button
                                                    type="button"
                                                    onClick={() => zakljuciPaket(selectedIzlazId)}
                                                    className="bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-2 rounded-xl text-[10px] font-black uppercase shadow transition-all"
                                                >
                                                    🏁 Zaključi
                                                </button>
                                                <button
                                                    type="button"
                                                    data-testid="dorada-fokus-close"
                                                    onClick={() => setDoradaModalOpen(false)}
                                                    aria-label="Zatvori prozor paketa dorade"
                                                    className="w-9 h-9 rounded-xl bg-theme-card border border-theme-border text-theme-muted hover:text-white hover:bg-red-600 font-black text-sm flex items-center justify-center transition-colors"
                                                >
                                                    ✕
                                                </button>
                                            </div>
                                        </div>

                                        {zadnjaDoradaAkcija && (
                                            <div className="shrink-0 px-3.5 py-1.5 bg-emerald-950/60 border-b border-emerald-500/30 flex items-center justify-between text-[10px] font-black text-emerald-300">
                                                <span>✅ Snimljeno: {zadnjaDoradaAkcija.tekst}</span>
                                                <span className="font-mono text-emerald-400/80">{zadnjaDoradaAkcija.vrijeme}</span>
                                            </div>
                                        )}

                                        {/* 2. SREDNJI RADNI DIO — JEDNAK IZGLED I PRILAGODLJIV SVAKOM EKRANU BEZ ODSIJECANJA */}
                                        <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3 flex flex-col gap-2 custom-scrollbar">
                                            {/* IZBOR NAMJENE KOD KREIRANJA NOVOG PAKETA DOK JE AKTIVAN RADNI NALOG: ZA NALOG ILI BEZ NALOGA */}
                                            {izlazPackageItems.length === 0 && radniNalog && (
                                                <div data-testid="dorada-namjena-switch" className="grid grid-cols-2 gap-1.5 bg-theme-panel p-1 rounded-xl border border-theme-border">
                                                    <button
                                                        type="button"
                                                        data-testid="dorada-namjena-rn"
                                                        onClick={() => {
                                                            setPaketRezim('RN');
                                                            setRucnoSlobodanPaket(false);
                                                            const poklapanje = pronadjiStavkuNalogaZaDimenzijuDorada(rnStavke, {
                                                                naziv: form.naziv,
                                                                deb: form.debljina,
                                                                sir: form.sirina,
                                                                duz: form.duzina,
                                                            });
                                                            if (poklapanje) {
                                                                setForm(prev => ({
                                                                    ...prev,
                                                                    rn_stavka_id: poklapanje.id,
                                                                    rn_jm: poklapanje.jm,
                                                                    jm: poklapanje.jmUnos || prev.jm,
                                                                    naruceno: parseFloat(poklapanje.naruceno || 0).toFixed(4),
                                                                    napravljeno: parseFloat(poklapanje.napravljeno || 0).toFixed(4),
                                                                }));
                                                            }
                                                        }}
                                                        className={`py-2 px-2 rounded-lg text-[10px] font-black uppercase truncate transition-all ${paketRezim === 'RN' ? 'bg-blue-600 text-white shadow' : 'text-theme-muted hover:text-theme-text'}`}
                                                    >
                                                        📋 Za {radniNalog}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        data-testid="dorada-namjena-slobodno"
                                                        onClick={() => {
                                                            setPaketRezim('SLOBODNO');
                                                            setRucnoSlobodanPaket(true);
                                                            setForm(prev => ({ ...prev, rn_stavka_id: null, naruceno: 0, napravljeno: 0 }));
                                                        }}
                                                        className={`py-2 px-2 rounded-lg text-[10px] font-black uppercase truncate transition-all ${paketRezim === 'SLOBODNO' ? 'bg-sky-600 text-white shadow' : 'text-theme-muted hover:text-theme-text'}`}
                                                    >
                                                        🆓 Bez naloga (Lager)
                                                    </button>
                                                </div>
                                            )}

                                            {izlazPackageItems.length === 0 && paketRezim === 'RN' && radniNalog && rnStavke.length > 0 && (
                                                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 custom-scrollbar">
                                                    <span className="text-[8px] font-black uppercase text-blue-300 shrink-0">Stavke RN:</span>
                                                    {rnStavke.map(rs => {
                                                        const jeOva = form.rn_stavka_id === rs.id;
                                                        return (
                                                            <button
                                                                key={rs.id}
                                                                type="button"
                                                                onClick={() => handleStavkaSelect(rs)}
                                                                className={`shrink-0 px-2.5 py-1 rounded-lg text-[9px] font-black border transition-all ${jeOva ? 'bg-blue-600 text-white border-blue-400' : 'bg-theme-panel text-theme-text border-theme-border hover:border-blue-400'}`}
                                                            >
                                                                {rs.dimenzije !== 'Nema u katalogu' && !rs.dimenzije?.includes('-') ? `${rs.dimenzije} • ` : ''}{rs.naziv_proizvoda}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            )}

                                            {/* KOMPAKTNI KALO / ULAZ-IZLAZ PREGLED U JEDNOM REDU */}
                                            <div className="grid grid-cols-3 gap-1.5 bg-theme-panel p-2 rounded-xl border border-theme-border text-center">
                                                <div className="bg-theme-card/85 px-2 py-1 rounded-lg border border-theme-border">
                                                    <span className="text-[8px] text-amber-500 uppercase font-black block">Ulaz Sirovina</span>
                                                    <span className="text-xs font-black text-theme-text font-mono">{ulazM3} m³</span>
                                                </div>
                                                <div className="bg-theme-card/85 px-2 py-1 rounded-lg border border-theme-border">
                                                    <span className="text-[8px] text-emerald-400 uppercase font-black block">Paket Izlaz</span>
                                                    <span className="text-xs font-black text-emerald-400 font-mono">{izlazM3} m³</span>
                                                </div>
                                                <div className="bg-theme-card/85 px-2 py-1 rounded-lg border border-theme-border">
                                                    <span className="text-[8px] text-red-400 uppercase font-black block">Kalo / Razlika</span>
                                                    <span className="text-xs font-black text-red-400 font-mono">{(parseFloat(ulazM3) - parseFloat(izlazM3)).toFixed(3)} m³</span>
                                                </div>
                                            </div>

                                            {/* 📋 KOMPAKTNA NORMA NALOGA (NARUČENO | NAPRAVLJENO | JOŠ FALI) */}
                                            {aktivnaNormaDorada && (
                                                <div
                                                    data-testid="dorada-norma-status"
                                                    className={`p-2.5 rounded-xl border space-y-1.5 ${
                                                        aktivnaNormaDorada.imaViska
                                                            ? 'bg-red-950/25 border-red-500/55'
                                                            : aktivnaNormaDorada.jeGotovo
                                                                ? 'bg-emerald-950/25 border-emerald-500/55'
                                                                : 'bg-amber-950/15 border-amber-500/45'
                                                    }`}
                                                >
                                                    <div className="grid grid-cols-3 gap-1.5 text-center">
                                                        <div className="bg-theme-card/90 px-2 py-1.5 rounded-lg border border-theme-border min-w-0">
                                                            <span className="text-[8px] font-black uppercase text-theme-muted block truncate">Naručeno</span>
                                                            <p className="text-xs sm:text-sm font-black font-mono text-theme-text truncate">
                                                                {formatirajBrojZaJm(aktivnaNormaDorada.narucenoPrikaz, aktivnaNormaDorada.prikazJm)} {formatirajJmLabel(aktivnaNormaDorada.prikazJm)}
                                                            </p>
                                                        </div>
                                                        <div className="bg-theme-card/90 px-2 py-1.5 rounded-lg border border-emerald-500/30 min-w-0">
                                                            <span className="text-[8px] font-black uppercase text-emerald-400 block truncate">Napravljeno</span>
                                                            <p className="text-xs sm:text-sm font-black font-mono text-emerald-400 truncate">
                                                                {formatirajBrojZaJm(aktivnaNormaDorada.napravljenoPrikaz, aktivnaNormaDorada.prikazJm)} {formatirajJmLabel(aktivnaNormaDorada.prikazJm)}
                                                            </p>
                                                        </div>
                                                        <div className={`px-2 py-1.5 rounded-lg border min-w-0 ${
                                                            aktivnaNormaDorada.imaViska
                                                                ? 'bg-red-950/40 border-red-500/60'
                                                                : aktivnaNormaDorada.jeGotovo
                                                                    ? 'bg-emerald-950/40 border-emerald-500/60'
                                                                    : 'bg-amber-950/35 border-amber-500/60'
                                                        }`}>
                                                            <span className={`text-[8px] font-black uppercase block truncate ${
                                                                aktivnaNormaDorada.imaViska ? 'text-red-400' : aktivnaNormaDorada.jeGotovo ? 'text-emerald-400' : 'text-amber-400'
                                                            }`}>
                                                                {aktivnaNormaDorada.imaViska ? '⚠️ Višak' : '⏳ Još fali'}
                                                            </span>
                                                            {aktivnaNormaDorada.imaViska ? (
                                                                <p className="text-xs sm:text-sm font-black font-mono text-red-400 truncate">
                                                                    +{formatirajBrojZaJm(Math.abs(aktivnaNormaDorada.faliPrikaz), aktivnaNormaDorada.prikazJm)} {formatirajJmLabel(aktivnaNormaDorada.prikazJm)}
                                                                </p>
                                                            ) : aktivnaNormaDorada.jeGotovo ? (
                                                                <p className="text-xs sm:text-sm font-black text-emerald-400 truncate">GOTOVO ✅</p>
                                                            ) : (
                                                                <p className="text-xs sm:text-sm font-black font-mono text-amber-400 truncate">
                                                                    {formatirajBrojZaJm(Math.max(0, aktivnaNormaDorada.faliPrikaz), aktivnaNormaDorada.prikazJm)} {formatirajJmLabel(aktivnaNormaDorada.prikazJm)}
                                                                </p>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {aktivnaNormaDorada.imaLiveUnos && (
                                                        <div className="text-[10px] font-black flex flex-wrap items-center justify-between gap-1">
                                                            <span className="text-theme-muted uppercase text-[9px]">Poslije unosa:</span>
                                                            {aktivnaNormaDorada.poslijeFaliM3 < -0.001 ? (
                                                                <span className="text-red-400 font-mono">
                                                                    ⚠️ Višak +{formatirajBrojZaJm(Math.abs(aktivnaNormaDorada.poslijeFaliPrikaz), aktivnaNormaDorada.prikazJm)} {formatirajJmLabel(aktivnaNormaDorada.prikazJm)}
                                                                </span>
                                                            ) : aktivnaNormaDorada.poslijeFaliM3 <= 0.001 ? (
                                                                <span className="text-emerald-400">✅ Norma 100% ispunjena!</span>
                                                            ) : (
                                                                <span className="text-amber-300 font-mono">
                                                                    Još će faliti: {formatirajBrojZaJm(aktivnaNormaDorada.poslijeFaliPrikaz, aktivnaNormaDorada.prikazJm)} {formatirajJmLabel(aktivnaNormaDorada.prikazJm)}
                                                                </span>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            )}

                                            {/* ✏️ KOMPAKTNI DODAJ / ODUZMI PANEL ZA OTVORENI PAKET ILI POLJA ZA NOVI PAKET */}
                                            {activeEditItem ? (
                                                <div data-testid="dorada-dodaj-oduzmi-panel" className="p-2.5 bg-theme-panel rounded-xl border border-blue-500/45 space-y-2">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <div className="min-w-0 flex-1">
                                                            <div className="text-xs font-black text-emerald-400 font-mono truncate">
                                                                📐 {activeEditItem.debljina}×{activeEditItem.sirina}×{activeEditItem.duzina} cm • {formatBrojBHS(parseFloat(activeEditItem.kolicina_final || 0), 3, { minDecimale: 3 })} m³
                                                            </div>
                                                            <div className="text-[10px] font-bold text-theme-text truncate">
                                                                {activeEditItem.naziv_proizvoda}
                                                            </div>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            data-testid="dorada-druga-dim-btn"
                                                            onClick={() => {
                                                                setActiveEditItem(null);
                                                                setUpdateMode('dodaj');
                                                                setForm(prev => ({
                                                                    ...prev,
                                                                    naziv: '',
                                                                    debljina: '',
                                                                    sirina: '',
                                                                    duzina: '',
                                                                    kolicina_ulaz: '',
                                                                    rn_stavka_id: null,
                                                                    naruceno: 0,
                                                                    napravljeno: 0,
                                                                }));
                                                                setOdabraneOznake([]);
                                                            }}
                                                            className="shrink-0 text-sky-300 hover:text-white text-[9px] font-black uppercase bg-sky-500/15 hover:bg-sky-600 border border-sky-500/35 px-2.5 py-1.5 rounded-lg transition-all"
                                                        >
                                                            + Druga dim.
                                                        </button>
                                                    </div>

                                                    {izlazPackageItems.length > 1 && (
                                                        <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-theme-border/60">
                                                            {izlazPackageItems.map((it, idx) => {
                                                                const akt = activeEditItem.id === it.id;
                                                                return (
                                                                    <button
                                                                        key={it.id}
                                                                        type="button"
                                                                        onClick={() => aktivirajStavkuDorade(it, rnStavke, updateMode, false)}
                                                                        className={`px-2 py-0.5 rounded-md text-[9px] font-black border transition-all ${akt ? 'bg-blue-600 text-white border-blue-400' : 'bg-theme-card text-theme-muted border-theme-border hover:text-theme-text'}`}
                                                                    >
                                                                        #{idx + 1}: {it.debljina}×{it.sirina}×{it.duzina}
                                                                    </button>
                                                                );
                                                            })}
                                                        </div>
                                                    )}

                                                    <div className="grid grid-cols-2 gap-1.5 bg-theme-card p-1 rounded-xl border border-theme-border">
                                                        <button
                                                            type="button"
                                                            data-testid="dorada-mode-dodaj"
                                                            onClick={() => { setUpdateMode('dodaj'); dimRefs.kolicina.current?.focus(); }}
                                                            className={`py-2.5 rounded-lg text-[11px] uppercase font-black transition-all ${updateMode === 'dodaj' ? 'bg-emerald-600 text-white shadow' : 'text-theme-muted hover:bg-theme-panel'}`}
                                                        >
                                                            ➕ Dodaj na paket
                                                        </button>
                                                        <button
                                                            type="button"
                                                            data-testid="dorada-mode-oduzmi"
                                                            onClick={() => { setUpdateMode('oduzmi'); dimRefs.kolicina.current?.focus(); }}
                                                            className={`py-2.5 rounded-lg text-[11px] uppercase font-black transition-all ${updateMode === 'oduzmi' ? 'bg-red-600 text-white shadow' : 'text-theme-muted hover:bg-theme-panel'}`}
                                                        >
                                                            ➖ Oduzmi sa paketa
                                                        </button>
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="space-y-2">
                                                    {izlazPackageItems.length > 0 && (
                                                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-sky-950/30 border border-sky-500/40 text-[10px]">
                                                            <span className="font-black text-sky-300 uppercase">➕ Nova dimenzija u paket {selectedIzlazId}</span>
                                                            <button
                                                                type="button"
                                                                onClick={() => aktivirajStavkuDorade(izlazPackageItems[0], rnStavke, 'dodaj', true)}
                                                                className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[9px] font-black uppercase shrink-0"
                                                            >
                                                                ↩ Dodaj / Oduzmi
                                                            </button>
                                                        </div>
                                                    )}

                                                    <div data-ds="product-section" className="relative overflow-visible z-40">
                                                        <label className="text-[8px] text-theme-muted uppercase ml-1 block mb-0.5 tracking-widest font-black">Proizvod (cm)</label>
                                                        <MasterSearch 
                                                            data={katalog} 
                                                            poljaZaPretragu={['sifra', 'naziv']} 
                                                            value={form.naziv}
                                                            onChange={(val) => setForm(prev => ({ ...prev, naziv: val }))}
                                                            onSelect={(k) => {
                                                                const paketVecSlobodan = izlazPackageItems.length > 0 && (!izlazPackageItems[0]?.rn_id && (!izlazPackageItems[0]?.broj_veze || izlazPackageItems[0]?.broj_veze === 'SLOBODNA_ROBA'));
                                                                const rnMatch = (!rucnoSlobodanPaket && !paketVecSlobodan && radniNalog)
                                                                    ? pronadjiStavkuNalogaZaDimenzijuDorada(rnStavke, { sifra: k.sifra, naziv: k.naziv, deb: k.visina, sir: k.sirina, duz: k.duzina })
                                                                    : null;

                                                                if (!rucnoSlobodanPaket && !paketVecSlobodan && radniNalog) {
                                                                    setPaketRezim(rnMatch ? 'RN' : 'SLOBODNO');
                                                                }

                                                                setForm(prev => ({
                                                                    ...prev,
                                                                    naziv: k.naziv,
                                                                    debljina: k.visina,
                                                                    sirina: k.sirina,
                                                                    duzina: k.duzina,
                                                                    jm: rnMatch?.jmUnos || 'kom',
                                                                    rn_jm: rnMatch?.jm || prev.rn_jm || 'm3',
                                                                    rn_stavka_id: rnMatch?.id || null,
                                                                    naruceno: rnMatch ? parseFloat(rnMatch.naruceno || 0).toFixed(4) : 0,
                                                                    napravljeno: rnMatch ? parseFloat(rnMatch.napravljeno || 0).toFixed(4) : 0,
                                                                }));
                                                                setTimeout(() => dimRefs.kolicina.current?.focus(), 80);
                                                            }}
                                                            placeholder="Pronađi proizvod ili unesi naziv..."
                                                            renderItem={(k) => (
                                                                <div>
                                                                    <div className="text-theme-text text-xs font-black">{k.visina}x{k.sirina}x{k.duzina} cm | {k.naziv} <span className="text-purple-400 ml-2">(Šifra: {k.sifra})</span></div>
                                                                    <div className="text-[10px] text-slate-400 mt-1 uppercase">Kat: {k.kategorija} | Baza: {k.default_jedinica}</div>
                                                                </div>
                                                            )}
                                                        />
                                                    </div>
                                                    <div className="grid grid-cols-3 gap-2">
                                                        <DimBox label="Deb (cm)" val={form.debljina} set={v => {
                                                            const rnMatch = (!rucnoSlobodanPaket && radniNalog && izlazPackageItems.length === 0)
                                                                ? pronadjiStavkuNalogaZaDimenzijuDorada(rnStavke, { naziv: form.naziv, deb: v, sir: form.sirina, duz: form.duzina })
                                                                : null;
                                                            if (!rucnoSlobodanPaket && radniNalog && izlazPackageItems.length === 0 && v && form.sirina && form.duzina) {
                                                                setPaketRezim(rnMatch ? 'RN' : 'SLOBODNO');
                                                            }
                                                            setForm(prev => ({ ...prev, debljina: v, rn_stavka_id: rnMatch ? rnMatch.id : (izlazPackageItems.length === 0 ? null : prev.rn_stavka_id), naruceno: rnMatch ? parseFloat(rnMatch.naruceno || 0).toFixed(4) : (izlazPackageItems.length === 0 ? 0 : prev.naruceno) }));
                                                        }} disabled={false} inputRef={dimRefs.debljina} onKeyDown={e => handleDimEnter(e, dimRefs.sirina)} />
                                                        <DimBox label="Šir (cm)" val={form.sirina} set={v => {
                                                            const rnMatch = (!rucnoSlobodanPaket && radniNalog && izlazPackageItems.length === 0)
                                                                ? pronadjiStavkuNalogaZaDimenzijuDorada(rnStavke, { naziv: form.naziv, deb: form.debljina, sir: v, duz: form.duzina })
                                                                : null;
                                                            if (!rucnoSlobodanPaket && radniNalog && izlazPackageItems.length === 0 && form.debljina && v && form.duzina) {
                                                                setPaketRezim(rnMatch ? 'RN' : 'SLOBODNO');
                                                            }
                                                            setForm(prev => ({ ...prev, sirina: v, rn_stavka_id: rnMatch ? rnMatch.id : (izlazPackageItems.length === 0 ? null : prev.rn_stavka_id), naruceno: rnMatch ? parseFloat(rnMatch.naruceno || 0).toFixed(4) : (izlazPackageItems.length === 0 ? 0 : prev.naruceno) }));
                                                        }} disabled={false} inputRef={dimRefs.sirina} onKeyDown={e => handleDimEnter(e, dimRefs.duzina)} />
                                                        <DimBox label="Duž (cm)" val={form.duzina} set={v => {
                                                            const rnMatch = (!rucnoSlobodanPaket && radniNalog && izlazPackageItems.length === 0)
                                                                ? pronadjiStavkuNalogaZaDimenzijuDorada(rnStavke, { naziv: form.naziv, deb: form.debljina, sir: form.sirina, duz: v })
                                                                : null;
                                                            if (!rucnoSlobodanPaket && radniNalog && izlazPackageItems.length === 0 && form.debljina && form.sirina && v) {
                                                                setPaketRezim(rnMatch ? 'RN' : 'SLOBODNO');
                                                            }
                                                            setForm(prev => ({ ...prev, duzina: v, rn_stavka_id: rnMatch ? rnMatch.id : (izlazPackageItems.length === 0 ? null : prev.rn_stavka_id), naruceno: rnMatch ? parseFloat(rnMatch.naruceno || 0).toFixed(4) : (izlazPackageItems.length === 0 ? 0 : prev.naruceno) }));
                                                        }} disabled={false} inputRef={dimRefs.duzina} onKeyDown={e => handleDimEnter(e, dimRefs.kolicina)} />
                                                    </div>
                                                </div>
                                            )}

                                            {/* GLAVNO POLJE KOLIČINA + JM U ISTOM REDU */}
                                            <div>
                                                <div className="flex items-center justify-between mb-1 px-1">
                                                    <label className="text-[9px] text-theme-muted uppercase font-black tracking-widest">
                                                        {activeEditItem ? (updateMode === 'oduzmi' ? 'Količina za ODUZIMANJE (−)' : 'Količina za DODAVANJE (+)') : 'Količina'}
                                                    </label>
                                                    {form.kolicina_ulaz && (
                                                        <span className="text-[10px] font-black text-emerald-400 font-mono">
                                                            = {liveIzlazPreracunM3} m³
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="grid grid-cols-12 gap-2">
                                                    <input
                                                        ref={dimRefs.kolicina}
                                                        type="number"
                                                        value={form.kolicina_ulaz}
                                                        onKeyDown={e => { if (e.key === 'Enter') saveIzlaz(); }}
                                                        onChange={e => setForm({...form, kolicina_ulaz: e.target.value})}
                                                        className={`col-span-8 h-12 px-3 bg-theme-panel border-2 rounded-xl text-2xl text-center font-black transition-all shadow-inner outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${activeEditItem && updateMode === 'oduzmi' ? 'border-red-500/60 text-red-400 focus:border-red-500' : 'border-emerald-500/55 text-emerald-400 focus:border-emerald-500'}`}
                                                        placeholder="0"
                                                    />
                                                    <select
                                                        value={form.jm}
                                                        onChange={e => setForm({...form, jm: e.target.value})}
                                                        className="col-span-4 h-12 bg-theme-panel rounded-xl text-theme-text font-black outline-none border border-theme-border focus:border-emerald-500 text-base uppercase px-2.5 cursor-pointer shadow-inner text-center"
                                                    >
                                                        <option value="kom">kom</option>
                                                        <option value="m3">m³</option>
                                                        <option value="m2">m²</option>
                                                        <option value="m1">m1</option>
                                                    </select>
                                                </div>
                                            </div>

                                            {/* KOMPAKTNE OZNAKE DORADE */}
                                            {dostupneOznake.length > 0 && (
                                                <div className="flex flex-wrap items-center gap-1.5 bg-theme-panel px-2.5 py-2 rounded-xl border border-theme-border">
                                                    <span className="text-[8px] text-theme-muted uppercase font-black mr-1">Obrada:</span>
                                                    {dostupneOznake.map(o => {
                                                        const isSelected = odabraneOznake.includes(o);
                                                        return (
                                                            <button
                                                                key={o}
                                                                type="button"
                                                                onClick={() => toggleOznaka(o)}
                                                                className={`px-2.5 py-1 rounded-lg text-[9px] font-black uppercase transition-all border ${isSelected ? 'bg-amber-600 border-amber-400 text-white shadow' : 'bg-theme-card border-theme-border text-theme-muted hover:text-theme-text'}`}
                                                            >
                                                                {isSelected ? '✓ ' : '+ '} {o}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            )}

                                            {/* SKLOPIVI PREGLED STAVKI U PAKETU */}
                                            {izlazPackageItems.length > 0 && (
                                                <div className="border border-theme-border rounded-xl overflow-hidden bg-theme-panel/60">
                                                    <button
                                                        type="button"
                                                        onClick={() => setPrikaziStavkeUDoradi(v => !v)}
                                                        className="w-full px-3 py-1.5 flex items-center justify-between text-[10px] font-black uppercase text-theme-muted hover:text-theme-text"
                                                    >
                                                        <span>📦 Stavke u paketu ({izlazPackageItems.length}) • Print / Brisanje</span>
                                                        <span>{prikaziStavkeUDoradi ? '▲ Sakrij' : '▼ Prikaži'}</span>
                                                    </button>
                                                    {prikaziStavkeUDoradi && (
                                                        <div className="p-2 space-y-1.5 max-h-40 overflow-y-auto border-t border-theme-border custom-scrollbar">
                                                            {izlazPackageItems.map(item => (
                                                                <div
                                                                    key={item.id}
                                                                    onClick={() => aktivirajStavkuDorade(item, rnStavke, 'dodaj', true)}
                                                                    className={`p-2 rounded-lg border flex items-center justify-between gap-2 cursor-pointer ${activeEditItem?.id === item.id ? 'border-blue-500 bg-blue-950/20' : 'border-theme-border bg-theme-card'}`}
                                                                >
                                                                    <div className="min-w-0">
                                                                        <div className="text-xs font-black text-emerald-400 font-mono">{item.debljina}×{item.sirina}×{item.duzina} cm</div>
                                                                        <div className="text-[10px] font-bold text-theme-text truncate">{item.naziv_proizvoda}</div>
                                                                    </div>
                                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                                        <div className="text-right mr-1">
                                                                            <div className="text-xs font-black text-emerald-400 font-mono">{item.kolicina_final} m³</div>
                                                                            <div className="text-[9px] text-theme-muted">{item.kolicina_ulaz} {item.jm}</div>
                                                                        </div>
                                                                        <button type="button" onClick={(e) => { e.stopPropagation(); const rnItem = item.rn_id || (item.broj_veze && item.broj_veze !== 'SLOBODNA_ROBA' ? item.broj_veze : 'SLOBODNA_ROBA'); printDeklaracijaPaketa(item.paket_id, [item], rnItem); }} className="px-2 py-1.5 rounded-lg bg-blue-600/20 text-blue-400 hover:bg-blue-600 hover:text-white text-[10px] font-black border border-blue-500/30" title="Print etikete">🖨️</button>
                                                                        <button type="button" onClick={(e) => obrisiStavkuIzPaketa(item, e)} className="px-2 py-1.5 rounded-lg bg-red-900/30 text-red-400 hover:bg-red-600 hover:text-white text-[10px] font-black border border-red-500/30" title="Obriši stavku">🗑️</button>
                                                                    </div>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>

                                        {/* 3. FIKSNO DNO SA GLAVNIM DUGMETOM — UVIJEK VIDLJIVO BEZ SKROLANJA (SHRINK-0) */}
                                        <div className="shrink-0 p-3 bg-theme-panel border-t border-theme-border">
                                            <button
                                                type="button"
                                                onClick={saveIzlaz}
                                                className={`w-full py-4 text-white font-black rounded-2xl uppercase shadow-xl active:scale-[0.99] transition-all text-xs sm:text-sm tracking-widest ${activeEditItem ? (updateMode === 'oduzmi' ? 'bg-red-600 hover:bg-red-500' : 'bg-emerald-600 hover:bg-emerald-500') : 'bg-emerald-600 hover:bg-emerald-500'}`}
                                            >
                                                {activeEditItem ? (updateMode === 'oduzmi' ? `➖ ODUZMI SA PAKETA ${selectedIzlazId}` : `➕ DODAJ NA PAKET ${selectedIzlazId}`) : `➕ DODAJ U PAKET ${selectedIzlazId}`}
                                            </button>
                                        </div>
                                    </div>
                                </div>,
                                document.body
                            )}
                        </div>
                    </div>
                </div>
            </div>
            
            <SaaS_DnevnikMasine 
                modul="Dorada" 
                header={header} 
                user={user} 
                saas={saas} 
                updatePolje={updatePolje} 
                toggleVelicina={toggleVelicinaPolja} 
                spremiDimenzije={spremiDimenzije}
                handleDragStart={handleDragStart}
                handleDragEnter={handleDragEnter}
                handleDrop={handleDrop}
                prikaziDialog={prikaziDialog}
                zatvoriDialog={zatvoriDialog}
            />
            
            {isScanning && <ScannerOverlay onScan={(text) => { if(scanTarget==='nalog') handleNalogSelect(text); else if(scanTarget==='ulaz') handleUlazInput(text, true); else handleIzlazInput(text, true); setIsScanning(false); }} onClose={() => setIsScanning(false)} />}
        </div>
    );
}