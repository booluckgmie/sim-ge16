// api/results.js — Vercel serverless function
// Proxies the electiondata.my /results endpoint (EC-declared results) for Melaka (default) or Sarawak (?e=sarawak).
// Env: ELECTIONDATA_API_KEY (server-side only, never sent to the browser or logged)

const https = require('https');

const ELECTIONS = {
  melaka: { state: 'Melaka', date: '2026-11-14', seats: ["N.01 Kuala Linggi", "N.02 Tanjung Bidara", "N.03 Ayer Limau", "N.04 Lendu", "N.05 Taboh Naning", "N.06 Rembia", "N.07 Gadek", "N.08 Machap Jaya", "N.09 Durian Tunggal", "N.10 Asahan", "N.11 Sungai Udang", "N.12 Pantai Kundor", "N.13 Paya Rumput", "N.14 Kelebang", "N.15 Pengkalan Batu", "N.16 Ayer Keroh", "N.17 Bukit Katil", "N.18 Ayer Molek", "N.19 Kesidang", "N.20 Kota Laksamana", "N.21 Duyong", "N.22 Bandar Hilir", "N.23 Telok Mas", "N.24 Bemban", "N.25 Rim", "N.26 Serkam", "N.27 Merlimau", "N.28 Sungai Rambai"], skip: [] },
  // Sarawak PRN13 (12 Dec 2026). The 29 seats won without a contest are not queried.
  sarawak: { state: 'Sarawak', date: '2026-12-12', seats: ["N.01 Opar", "N.02 Tasik Biru", "N.03 Tanjong Datu", "N.04 Pantai Damai", "N.05 Demak Laut", "N.06 Tupong", "N.07 Samariang", "N.08 Satok", "N.09 Padungan", "N.10 Pending", "N.11 Batu Lintang", "N.12 Kota Sentosa", "N.13 Batu Kitang", "N.14 Batu Kawah", "N.15 Asajaya", "N.16 Muara Tuang", "N.17 Stakan", "N.18 Serembu", "N.19 Mambong", "N.20 Tarat", "N.21 Tebedu", "N.22 Kedup", "N.23 Bukit Semuja", "N.24 Sadong Jaya", "N.25 Simunjan", "N.26 Gedong", "N.27 Sebuyau", "N.28 Lingga", "N.29 Beting Maro", "N.30 Balai Ringin", "N.31 Bukit Begunan", "N.32 Simanggang", "N.33 Engkilili", "N.34 Batang Ai", "N.35 Saribas", "N.36 Layar", "N.37 Bukit Saban", "N.38 Kalaka", "N.39 Krian", "N.40 Kabong", "N.41 Kuala Rajang", "N.42 Semop", "N.43 Daro", "N.44 Jemoreng", "N.45 Repok", "N.46 Meradong", "N.47 Pakan", "N.48 Meluan", "N.49 Ngemah", "N.50 Machan", "N.51 Bukit Assek", "N.52 Dudong", "N.53 Bawang Assan", "N.54 Pelawan", "N.55 Nangka", "N.56 Dalat", "N.57 Tellian", "N.58 Balingian", "N.59 Tamin", "N.60 Kakus", "N.61 Pelagus", "N.62 Katibas", "N.63 Bukit Goram", "N.64 Baleh", "N.65 Belaga", "N.66 Murum", "N.67 Jepak", "N.68 Tanjong Batu", "N.69 Kemena", "N.70 Samalaju", "N.71 Bekenu", "N.72 Lambir", "N.73 Piasau", "N.74 Pujut", "N.75 Senadin", "N.76 Marudi", "N.77 Telang Usan", "N.78 Mulu", "N.79 Bukit Kota", "N.80 Batu Danau", "N.81 Ba'kelalan", "N.82 Bukit Sari"], skip: [2, 3, 4, 5, 6, 7, 14, 15, 23, 24, 25, 26, 27, 28, 32, 34, 35, 36, 40, 41, 42, 44, 55, 56, 61, 62, 70, 71, 81] },
};
const cache = {};

function upstream(path) {
  return new Promise((resolve, reject) => {
    const key = process.env.ELECTIONDATA_API_KEY;
    if (!key) return reject(Object.assign(new Error('not configured'), { code: 'NOKEY' }));
    const req = https.request({
      hostname: 'api.electiondata.my',
      path,
      method: 'GET',
      headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
    }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => {
        if (res.statusCode !== 200) return resolve({ status: res.statusCode, data: null });
        try { resolve({ status: 200, data: JSON.parse(body) }); }
        catch (e) { reject(new Error('bad upstream json')); }
      });
    });
    req.on('error', reject);
    req.setTimeout(8000, () => req.destroy(new Error('upstream timeout')));
    req.end();
  });
}

async function getAll(cfg) {
  const out = await Promise.all(cfg.seats.map(async (seat, i) => {
    if (cfg.skip.indexOf(i) >= 0) return { i, seat, declared: false, skip: true, b: [] };
    const q = '/v1/results?seat=' + encodeURIComponent(seat) + '&state=' + encodeURIComponent(cfg.state) + '&date=' + cfg.date;
    const r = await upstream(q);
    if (r.status !== 200 || !r.data) return { i, seat, declared: false, b: [] };
    const ballot = Array.isArray(r.data.ballot) ? r.data.ballot : [];
    const st = (Array.isArray(r.data.stats) && r.data.stats[0]) || {};
    const win = ballot.find((c) => typeof c.result === 'string' && c.result.indexOf('won') === 0);
    const declared = !!win && (st.voter_turnout || 0) > 0;
    return {
      i, seat, declared,
      w: win ? { name: win.name, party: win.party, coal: win.coalition, votes: win.votes } : null,
      maj: st.majority || 0, maj_p: st.majority_perc || null,
      turnout: st.voter_turnout || 0, turnout_p: st.voter_turnout_perc || null,
      rejected: st.votes_rejected || 0,
      b: ballot.map((c) => ({ n: c.name, p: c.party, c: c.coalition, v: c.votes, pc: c.votes_perc, r: c.result })),
    };
  }));
  return { updated: Date.now(), seats: out };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const e = req.query && req.query.e === 'sarawak' ? 'sarawak' : 'melaka';
    const c = cache[e];
    let data;
    if (c && Date.now() - c.t < 30000) data = c.v;
    else { data = await getAll(ELECTIONS[e]); cache[e] = { t: Date.now(), v: data }; }
    res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=60');
    return res.status(200).json({ ok: true, data });
  } catch (err) {
    const notConfigured = err && err.code === 'NOKEY';
    console.error('results error:', err && err.message);
    return res.status(notConfigured ? 503 : 502).json({
      error: notConfigured ? 'Results are not configured' : 'Results are temporarily unavailable',
    });
  }
};
