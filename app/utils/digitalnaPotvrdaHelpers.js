export const POTVRDE_MODUL_KEY = 'digitalne_potvrde_dokumenata';
export const DOZVOLA_POTVRDA_PONUDE = 'Potvrda Ponuda (Prihvaćeno)';
export const DOZVOLA_POTVRDA_OTPREMNICE = 'Potvrda Otpremnica (Isporučeno & Prihvaćeno)';

export function mozePotvrditiPonuduInterno(user) {
    if (!user) return false;
    const uloga = String(user.uloga || '').toLowerCase().trim();
    if (uloga === 'superadmin') return true;
    const dozvole = Array.isArray(user.dozvole) ? user.dozvole : [];
    return dozvole.includes(DOZVOLA_POTVRDA_PONUDE);
}

export function mozePotvrditiOtpremnicuInterno(user) {
    if (!user) return false;
    const uloga = String(user.uloga || '').toLowerCase().trim();
    if (uloga === 'superadmin') return true;
    const dozvole = Array.isArray(user.dozvole) ? user.dozvole : [];
    return dozvole.includes(DOZVOLA_POTVRDA_OTPREMNICE);
}

/**
 * Deterministički sigurnosni token za link i QR kod dokumenta (isti izračun na klijentu i serveru,
 * sprječava nasumično pogađanje brojeva tuđih ponuda ili otpremnica).
 */
export function izracunajTokenPotvrde(tip, id) {
    const cleanTip = String(tip || '').trim().toLowerCase();
    const cleanId = String(id || '').trim().toUpperCase();
    const ulaz = `TTM-ERP-VERIFY-2026::${cleanTip}::${cleanId}::SIG-9481`;
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < ulaz.length; i++) {
        const c = ulaz.charCodeAt(i);
        h1 ^= c;
        h1 = Math.imul(h1, 0x01000193);
        h2 ^= c + i * 31;
        h2 = Math.imul(h2, 0x85ebca6b);
    }
    const p1 = (h1 >>> 0).toString(36);
    const p2 = (h2 >>> 0).toString(36);
    return `${p1}${p2}`.slice(0, 14);
}

export function izgradiUrlDigitalnePotvrde(tip, id, { kontakt = '', origin = '' } = {}) {
    const cleanTip = String(tip || '').toLowerCase().includes('pon') ? 'ponuda' : 'otpremnica';
    const cleanId = String(id || '').trim();
    const base =
        origin ||
        (typeof window !== 'undefined' && window.location?.origin
            ? window.location.origin
            : 'https://pilana-erp.vercel.app');
    const token = izracunajTokenPotvrde(cleanTip, cleanId);
    const params = new URLSearchParams({ tip: cleanTip, id: cleanId, t: token });
    if (kontakt) params.set('k', String(kontakt).trim());
    return `${base}/potvrda?${params.toString()}`;
}

export function kljucPotvrdeDokumenta(tip, id) {
    const cleanTip = String(tip || '').toLowerCase().includes('pon') ? 'ponuda' : 'otpremnica';
    return `${cleanTip}:${String(id || '').trim().toUpperCase()}`;
}
