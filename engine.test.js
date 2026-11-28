// Run: node tests/engine.test.js
const CF = require('../js/engine.js');
let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else { fail++; console.log('FAIL', name, '\n  got ', got, '\n  want', want); }
};
const S = CF.toSatang;

// --- scenario: salary 30,000/month in 2026 (BE 2569), WHT 165, SS 875 ---
const st = CF.newState();
CF.setOpening(st, '2026-01-01', { '1101': S(2000), '1102': S(18000) });
for (let m = 1; m <= 11; m++) {
  const d = '2026-' + String(m).padStart(2, '0') + '-25';
  CF.saveTxn(st, 'inc', { date: d, name: 'เงินเดือน', cat: '4101', acc: '1102', amount: S(30000), wht: S(165), ss: S(875) });
  CF.saveTxn(st, 'exp', { date: d.slice(0, 8) + '01', name: 'ค่าเช่าห้อง', cat: '5103', acc: '1102', amount: S(6000) });
}
const t1 = CF.saveTxn(st, 'exp', { date: '2026-11-05', name: 'ข้าวมันไก่', cat: '5101', acc: '1101', amount: S(50) });
CF.saveTxn(st, 'tr', { date: '2026-11-03', name: '', from: '1102', to: '1101', amount: S(3000) });
const sp = CF.saveTxn(st, 'exp', { date: '2026-11-20', name: 'ห้าง', acc: '2101', amount: S(1000), splits: [{ cat: '5101', amount: S(600) }, { cat: '5105', amount: S(400) }] });

eq('voucher PV prefix', t1.no.slice(0, 6), 'PV6911');
eq('opening is JV', st.txns[0].no, 'JV6901-0001');
eq('salary IV numbering', st.txns[1].no, 'IV6901-0001');
eq('split lines', sp.lines.length, 3);
eq('split balanced', CF.isBalanced(sp.lines), true);

let threw = '';
try { CF.saveTxn(st, 'exp', { date: '2026-11-20', name: 'x', acc: '1101', amount: S(100), splits: [{ cat: '5101', amount: S(60) }] }); } catch (e) { threw = e.message; }
eq('split mismatch rejected', threw, 'ยอดที่แยกยังไม่เท่ากับยอดบิล');

// trial balance must balance for full year and for a sub-period
const tb = CF.trialBalance(st, '2026-01-01', '2026-11-30');
eq('TB balanced (year)', tb.ok, true);
const tb2 = CF.trialBalance(st, '2026-11-01', '2026-11-30');
eq('TB balanced (period w/ RE b/f)', tb2.ok, true);
eq('TB totals equal', tb2.dr, tb2.cr);

// balance sheet
const bs = CF.balanceSheet(st, '2026-11-30');
eq('BS balanced', bs.ok, true);
// cash: 2000 + 3000 - 50
eq('cash balance', CF.balance(st, '1101', null, '2026-11-30'), S(4950));
// bank: 18000 + 11*28960 - 11*6000 - 3000
eq('bank balance', CF.balance(st, '1102', null, '2026-11-30'), S(18000 + 11 * 28960 - 66000 - 3000));
eq('credit card liability', CF.balance(st, '2101', null, '2026-11-30'), S(1000));

// ledger running balance
const lg = CF.ledger(st, '1101', '2026-11-01', '2026-11-30');
eq('ledger opening', lg.opening, S(2000));
eq('ledger closing', lg.closing, S(4950));
eq('ledger in/out', [lg.inc, lg.dec], [S(3000), S(50)]);

// month totals
const pt = CF.periodTotals(st, '2026-11-01', '2026-11-30');
eq('Nov income', pt.inc, S(30000));
eq('Nov expense (rent+food+split+SS)', pt.exp, S(6000 + 50 + 1000 + 875));

// tax: actual 11 months
const tx = CF.computeTax(st, 2026, { project: false });
eq('income actual', tx.income, 330000);
eq('SS actual', tx.ded.find((d) => d.label === 'ประกันสังคม').v, 9625);
// projected full year: 360,000 ; SS 10,500 ; net 360000-100000-60000-10500 = 189,500 ; tax 1,975
const tp = CF.computeTax(st, 2026, { project: true });
eq('income projected', tp.income, 360000);
eq('net projected', tp.net, 189500);
eq('tax projected', tp.tax, 1975);
eq('wht projected', tp.wht, 1980);
eq('due projected (refund 5)', tp.due, -5);

// rules for 2568 SS cap 9000
eq('rules 2568 ssCap', CF.rulesFor(2568).ssCap, 9000);
eq('rules 2570 falls back to latest', CF.rulesFor(2570).ssCap, 10500);

// bracket tax
eq('bracket 1,000,000', CF.bracketTax(1000000, CF.rulesFor(2569).brackets).tax, 115000);
eq('bracket 150,000', CF.bracketTax(150000, CF.rulesFor(2569).brackets).tax, 0);

// deductions caps
st.settings.deductions[2569] = { life: 150000, health: 30000, ssf: 500000, rmf: 500000 };
const td = CF.computeTax(st, 2026, { project: true });
const dv = (l) => (td.ded.find((d) => d.label === l) || { v: 0 }).v;
eq('life capped 100k', dv('เบี้ยประกันชีวิต'), 100000);
eq('health 0 because life+health cap', dv('เบี้ยประกันสุขภาพ'), 0);
eq('SSF 30% of income', dv('SSF'), 108000);
eq('RMF 30% of income', dv('RMF'), 108000);
st.settings.deductions[2569] = {};

// alternative 0.5% method
const st2 = CF.newState();
st2.accounts.push({ code: '4301', name: 'ค้าขาย', g: 4, tax: '40(8)', hidden: false });
CF.saveTxn(st2, 'inc', { date: '2026-03-01', name: 'ขายของ', cat: '4301', acc: '1101', amount: S(2000000) });
const t2 = CF.computeTax(st2, 2026, {});
// method1: 2,000,000 - 60% (1,200,000) - 60,000 = 740,000 -> tax 7,500+20,000+36,000 = 63,500 ; m2 = 10,000
eq('40(8) method1', t2.taxM1, 63500);
eq('40(8) m2 lower so not used', t2.useM2, false);

// 'none' income excluded from tax
CF.saveTxn(st2, 'inc', { date: '2026-03-02', name: 'คืนเงินยืม', cat: '4901', acc: '1101', amount: S(5000) });
eq('none income excluded', CF.computeTax(st2, 2026, {}).income, 2000000);

// guessing
eq('guess from history', (CF.guess(st, 'ข้าวมันไก่', 'exp') || {}).cat, '5101');
eq('guess keyword grab', (CF.guess(st, 'grab ไปทำงาน', 'exp') || {}).cat, '5102');
eq('suggest prefix', CF.suggest(st, 'ข้าว', 'exp').map((x) => x.name), ['ข้าวมันไก่']);

// duplicates
const f = { date: '2026-11-28', name: 'กาแฟ', cat: '5101', acc: '1101', amount: S(65) };
CF.saveTxn(st, 'exp', f);
eq('duplicate detected', !!CF.findDuplicate(st, 'exp', f), true);
eq('different date not dup', !!CF.findDuplicate(st, 'exp', Object.assign({}, f, { date: '2026-11-27' })), false);
eq('different amount not dup', !!CF.findDuplicate(st, 'exp', Object.assign({}, f, { amount: S(70) })), false);

// void excludes from reports and keeps number
const before = CF.periodTotals(st, '2026-11-01', '2026-11-30').exp;
CF.voidTxn(st, t1.id);
eq('void removes amount', CF.periodTotals(st, '2026-11-01', '2026-11-30').exp, before - S(50));
const nx = CF.saveTxn(st, 'exp', { date: '2026-11-29', name: 'น้ำ', cat: '5101', acc: '1101', amount: S(10) });
eq('numbers never reused', nx.no > t1.no, true);
eq('TB still balanced after void', CF.trialBalance(st, '2026-01-01', '2026-12-31').ok, true);

// edit keeps number
const no0 = nx.no;
CF.saveTxn(st, 'exp', { date: '2026-11-29', name: 'น้ำดื่ม', cat: '5101', acc: '1101', amount: S(20) }, nx.id);
eq('edit keeps voucher no', st.txns.find((t) => t.id === nx.id).no, no0);

// backup roundtrip
const back = CF.importData(CF.exportData(st));
eq('backup roundtrip txns', back.txns.length, st.txns.length);
let bad = ''; try { CF.importData('{"x":1}'); } catch (e) { bad = e.message; }
eq('bad backup rejected', bad, 'ไฟล์นี้ไม่ใช่ไฟล์สำรองของ Cashfull');

// income validation
let iv = ''; try { CF.saveTxn(st, 'inc', { date: '2026-11-25', name: 'x', cat: '4101', acc: '1102', amount: S(100), wht: S(200) }); } catch (e) { iv = e.message; }
eq('wht > income rejected', iv, 'ภาษีหักและประกันสังคมมากกว่ายอดรายรับ');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
