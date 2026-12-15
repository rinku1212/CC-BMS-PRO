import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  calculateAutoQuotation,
  computeTileAreaWithWastage,
  numberToWordsBn,
  numberToWordsEn,
  validateQuotationForIssue,
} from '../src/lib/quotationMath.ts';
import {
  QUICK_ENTRY_SAMPLE_BN,
  QUICK_ENTRY_SAMPLE_EN,
  parseQuickEntryText,
} from '../src/lib/quickEntryParser.ts';
import {buildQuotationDocument} from '../src/lib/docModel.ts';
import {DEFAULT_DOC_SETTINGS, DEFAULT_EXTRA_CONFIG} from '../src/data/defaultSettings.ts';
import {sanitizeEditorHtml} from '../src/lib/editorHtmlAst.ts';

function extractV3Script(html: string): string {
  const start = html.lastIndexOf('<script>');
  const end = html.lastIndexOf('</script>');
  assert.ok(start !== -1 && end > start, 'Expected <script> block in V3 HTML');
  return html.slice(start + '<script>'.length, end);
}

function createV3DomSandbox() {
  const storage = new Map<string, string>();
  const elements = new Map<string, any>();
  const makeEl = (id = '') => ({
    id,
    innerHTML: '',
    textContent: '',
    style: {} as Record<string, string>,
    className: '',
    dataset: {} as Record<string, string>,
    files: [] as any[],
    closest: () => null,
    click: () => {},
  });
  for (const id of ['st', 'pg', 'lg', 'bk', 'nx', 'tb', 'm', 'sfb', 'fi']) {
    elements.set(id, makeEl(id));
  }
  const navEl = makeEl('nav');
  const listeners = new Map<string, Array<(e: any) => void>>();
  const alerts: string[] = [];

  const sandbox: any = {
    window: {} as any,
    document: {
      title: 'COLOUR CAT Quotation Form V3',
      querySelector: (sel: string) => {
        if (sel.startsWith('#')) {
          return elements.get(sel.slice(1)) || makeEl(sel.slice(1));
        }
        if (sel === 'nav') return navEl;
        return null;
      },
      createElement: () => makeEl(),
      createRange: () => ({selectNodeContents: () => {}}),
      addEventListener: (type: string, fn: (e: any) => void) => {
        const list = listeners.get(type) || [];
        list.push(fn);
        listeners.set(type, list);
      },
    },
    localStorage: {
      getItem: (k: string) => (storage.has(k) ? storage.get(k)! : null),
      setItem: (k: string, v: string) => storage.set(k, String(v)),
    },
    navigator: {},
    Notification: function Notification() {},
    Blob: class Blob {
      constructor(_parts: any[]) {}
    },
    URL: {createObjectURL: () => 'blob:mock'},
    alert: (m: string) => alerts.push(m),
    confirm: () => true,
    scrollTo: () => {},
    scrollY: 0,
    print: () => {},
    setTimeout,
    clearTimeout,
    Intl,
    Math,
    Date,
    Number,
    String,
    Array,
    Object,
    JSON,
    Set,
    RegExp,
    Error,
  };
  sandbox.window = sandbox;
  sandbox.Notification.permission = 'default';
  return {sandbox, elements, listeners, alerts, storage};
}

describe('V3.1 Quotation Math, Quick Entry, DocModel, Sanitizer & Standalone V3 HTML', () => {
  it('ISS-03: React auto-calculate engine handles Modes 1/2/3, tile wastage, extras, discount cap, VAT, override & words', () => {
    const tileCalc = computeTileAreaWithWastage(1000, 10, true);
    assert.deepEqual(tileCalc, {measuredQty: 1000, wastageQty: 100, chargeableQty: 1100});
    const tileNoCharge = computeTileAreaWithWastage(1000, 10, false);
    assert.deepEqual(tileNoCharge, {measuredQty: 1000, wastageQty: 100, chargeableQty: 1000});

    const summary = calculateAutoQuotation(
      {
        packages: [
          {
            id: 'pkg1',
            name: 'Interior + Tile',
            pricingMode: 1,
            perFlatRate: 0,
            flatsCount: 0,
            lumpSum: 0,
            lines: [
              {id: 'l1', desc: 'Interior Wall Paint', unit: 'SFT', qty: 1000, rate: 25},
              {
                id: 'l2',
                desc: 'Floor Tile Fixing',
                unit: 'SFT',
                qty: 500,
                rate: 40,
                isTile: true,
                wastagePct: 10,
                chargeWastage: true,
              },
            ],
          },
          {
            id: 'pkg2',
            name: 'Common Area Flat Pack',
            pricingMode: 2,
            perFlatRate: 10000,
            flatsCount: 4,
            lumpSum: 0,
            lines: [],
          },
          {
            id: 'pkg3',
            name: 'Roof WP Lump Sum',
            pricingMode: 3,
            perFlatRate: 0,
            flatsCount: 0,
            lumpSum: 50000,
            lines: [],
          },
        ],
        discount: 7000,
        vatPct: 5,
        overrideTotal: null,
        overrideReason: '',
        wpTdsVerified: true,
      },
      {
        int_salt: {mode: 'Extra', unit: 'SFT', qty: '100', rate: '20'},
        ext_alg: {mode: 'Optional', unit: 'SFT', qty: '100', rate: '15'},
      },
    );

    // Base: (1000*25=25000 + 550*40=22000) + 4*10000 + 50000 = 47000 + 40000 + 50000 = 137000
    assert.equal(summary.baseTotal, 137000);
    assert.equal(summary.extraTotal, 2000);
    assert.equal(summary.optionalTotal, 1500);
    assert.equal(summary.subtotal, 139000);
    assert.equal(summary.taxableSubtotal, 132000);
    assert.equal(summary.vatAmount, 6600);
    assert.equal(summary.calculatedGrandTotal, 138600);
    assert.equal(summary.finalGrandTotal, 138600);
    assert.equal(summary.comparison.hasMultiple, true);
    assert.equal(summary.comparison.lowestPackage?.name, 'Common Area Flat Pack');
    assert.equal(summary.comparison.highestPackage?.name, 'Roof WP Lump Sum');
    assert.equal(summary.generatedBoqRows.length, 5); // 2 mode-1 lines + pkg2 + pkg3 + 1 Extra

    assert.equal(numberToWordsEn(155250.5), 'One Lakh Fifty Five Thousand Two Hundred Fifty Taka and Fifty Poisha Only');
    assert.equal(numberToWordsBn(155000), 'এক লক্ষ পঞ্চান্ন হাজার টাকা মাত্র');
  });

  it('ISS-03: validateQuotationForIssue enforces BD mobile, non-negative rules, override reason & WP TDS check', () => {
    const res = validateQuotationForIssue({
      targetStatus: 'Final',
      answers: {
        phone: '12345',
        floors: '3.5',
        works: ['Waterproofing/ওয়াটারপ্রুফিং'],
        wp_system: '2K Cementitious Waterproofing',
      },
      calcMode: 'auto',
      autoConfig: {
        packages: [
          {id: 'p1', name: 'Main', pricingMode: 3, perFlatRate: 0, flatsCount: 0, lumpSum: 50000, lines: []},
        ],
        discount: 60000,
        vatPct: 120,
        overrideTotal: 45000,
        overrideReason: '',
        wpTdsVerified: false,
      },
    });
    assert.ok(res.errors.some((e) => e.includes('11-digit Bangladesh')));
    assert.ok(res.errors.some((e) => e.includes('whole number')));
    assert.ok(res.errors.some((e) => e.includes('TDS verification')));
    assert.ok(res.errors.some((e) => e.includes('Discount cannot exceed')));
    assert.ok(res.errors.some((e) => e.includes('VAT %')));
    assert.ok(res.errors.some((e) => e.includes('zero calculated quotation')));

    const resReason = validateQuotationForIssue({
      targetStatus: 'Final',
      answers: {phone: '01712345678', floors: '3'},
      calcMode: 'auto',
      autoConfig: {
        packages: [
          {id: 'p1', name: 'Main', pricingMode: 3, perFlatRate: 0, flatsCount: 0, lumpSum: 50000, lines: []},
        ],
        discount: 0,
        vatPct: 0,
        overrideTotal: 45000,
        overrideReason: '',
        wpTdsVerified: true,
      },
    });
    assert.ok(resReason.errors.some((e) => e.includes('override reason')));
  });

  it('ISS-03: standalone V3 HTML has single calc(), executes Mode 1/2/3, tile wastage, val(), valI(), out1(), issue() & DOM Step 4 cleanly', () => {
    const htmlPath = path.resolve(process.cwd(), 'public/assets/aistudio/colourcat_quotation_form_v3_5da47988.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    const script = extractV3Script(html);

    // Ensure duplicate function calc(p) was permanently removed
    const calcMatches = script.match(/function calc\(/g) || [];
    assert.equal(calcMatches.length, 1, 'Expected exactly one function calc(p) in V3 HTML');

    const {sandbox, elements, listeners, alerts} = createV3DomSandbox();
    vm.runInNewContext(script, sandbox);

    const {CCQ} = sandbox.window;
    assert.ok(CCQ && typeof CCQ.calc === 'function');
    assert.match(CCQ.dhk(), /^\d{4}-\d{2}-\d{2}$/);

    // Configure Mode 1 with Tile wastage + Multi-row Interior BOQ + Mode 2 Package-level flats
    vm.runInNewContext(
      `
      D['c.name'] = 'Test Client V3';
      D['c.mob'] = '+৮৮০১৭১২৩৪৫৬৭৮';
      D['c.adr'] = 'Muradpur, Chattogram';
      D['c.fl'] = 4;
      D['w.int'] = 1;
      D['w.tile'] = 1;
      D['w.wp'] = 1;
      D['p.int'] = 1;
      D['p.tile'] = 1;
      D['p.wp'] = 2;
      D['m.1'] = 1;
      D['bo.int'] = [
        {l: 'Living', d: 'Plastic Paint', q: 500, u: 0, uc: '', r: 20, n: ''},
        {l: 'Bedroom', d: 'Luxury Paint', q: 500, u: 0, uc: '', r: 30, n: ''}
      ];
      D['bo.tile'] = [
        {l: 'Floor', d: 'Tiles', q: 200, u: 0, uc: '', r: 50, n: ''}
      ];
      D['tile.ws'] = 10;
      D['tile.wc'] = 1;
      D['m.2'] = 2;
      D['fp.2'] = 15000;
      D['fc.2'] = 6; // package-level flat count without c.flats
      D['wp.lc'] = [0]; // Roof/terrace triggers TDS requirement
      D['ov.2'] = 88000; // override without reason should trigger valI error
      D['ovr.2'] = '';
      step = 4;
      render();
      `,
      sandbox,
    );

    const step4Html = elements.get('m').innerHTML;
    assert.ok(step4Html.includes('data-bo="int|0|l"'), 'Step 4 should render multi-row BOQ inputs');
    assert.ok(step4Html.includes('data-ba="int"'), 'Step 4 should render + Add row button');
    assert.ok(step4Html.includes('Package comparison') || step4Html.includes('প্যাকেজ তুলনা'));
    assert.ok(step4Html.includes('wp.tds'), 'Step 4 should render WP TDS check for roof/terrace');

    // Verify DOM click for adding a BOQ row works
    const clickHandlers = listeners.get('click') || [];
    clickHandlers.forEach((fn) =>
      fn({target: {closest: () => ({dataset: {ba: 'int'}, id: ''})}}),
    );
    const intRowsLen = vm.runInNewContext(`D['bo.int'].length`, sandbox);
    assert.equal(intRowsLen, 3);
    // Remove row 2 back cleanly
    clickHandlers.forEach((fn) =>
      fn({target: {closest: () => ({dataset: {bd: 'int|2'}, id: ''})}}),
    );

    // Check val() passes on Mode 2 fc.2=6 (without c.flats)
    const valErrs = Array.from(CCQ.val());
    assert.equal(valErrs.length, 0, `Unexpected val() errors: ${valErrs.join('; ')}`);

    // Check calc(1) = (500*20 + 500*30) + ((200 + 20)*50) = 10000 + 15000 + 11000 = 36000
    const c1 = CCQ.calc(1);
    assert.equal(c1.base, 36000);
    assert.equal(c1.tot, 36000);

    // Check calc(2) = 6 * 15000 = 90000 calculated, overridden to 88000
    const c2 = CCQ.calc(2);
    assert.equal(c2.calcT, 90000);
    assert.equal(c2.tot, 88000);

    // out1 uses c.lines, flats(2), override diff, and Dhaka date
    const outPkg1 = CCQ.out1(1);
    assert.ok(outPkg1.includes('Living'), 'out1 must include BOQ row 1 location');
    assert.ok(outPkg1.includes('Luxury Paint'), 'out1 must include BOQ row 2 description');
    assert.ok(outPkg1.includes('36,000'), 'out1 must print computed total 36,000');

    const outPkg2 = CCQ.out1(2);
    assert.ok(outPkg2.includes('6 '), 'out1 must show 6 flats from fc.2');
    assert.ok(outPkg2.includes('88,000'));

    // issue() must reject missing WP TDS and missing override reason
    vm.runInNewContext(`issue();`, sandbox);
    const blockedMsgs = vm.runInNewContext(`Array.from(msg)`, sandbox) as string[];
    assert.ok(blockedMsgs.some((m) => m.includes('override') || m.includes('কারণ')));
    assert.ok(blockedMsgs.some((m) => m.includes('TDS')));
    assert.equal(vm.runInNewContext(`IS.length`, sandbox), 0);

    // Satisfy WP TDS & override reason -> issue() succeeds and writes rev, snap, sx, dhk date
    vm.runInNewContext(
      `D['wp.tds'] = 1; D['ovr.2'] = 'Client loyalty discount'; issue();`,
      sandbox,
    );
    const issuedCount = vm.runInNewContext(`IS.length`, sandbox);
    assert.equal(issuedCount, 2);
    assert.ok(alerts.length > 0);
    const firstIssued = vm.runInNewContext(`JSON.parse(JSON.stringify(IS[0]))`, sandbox);
    assert.equal(firstIssued.rev, 1);
    assert.equal(firstIssued.date, CCQ.dhk());
    assert.ok(firstIssued.snap && typeof firstIssued.snap === 'object');
    assert.ok(Array.isArray(firstIssued.sx));

    // Backup self-check
    const bk = CCQ.mkBackup();
    assert.equal(CCQ.chkB(bk), '');
  });

  it('ISS-08: docModel renders full v2Checklist sections (extraTreatments, ceiling paint, exterior enamels, tile, gypsum, responsibilities & packageTerms)', () => {
    const built = buildQuotationDocument({
      refNumber: 'khu-261214001',
      quotationNo: 'CC/QTN/261214001',
      quoteDate: '2026-12-14',
      language: 'English',
      lengthMode: 'Full',
      answers: {
        client: 'DocModel Test Client',
        address: 'Khulshi Hill',
        works: [
          'Interior Painting/ভেতরের পেইন্টিং',
          'Waterproofing/ওয়াটারপ্রুফিং',
          'Tile/টাইল',
          'Gypsum/জিপসাম',
        ],
        grand: '150,000',
      },
      boqRows: [],
      extraConfig: {
        ...DEFAULT_EXTRA_CONFIG,
        v2Checklist: {
          interiorCeilingPaint: 'Distemper 2 Coats',
          exteriorEnamelItems: ['Grills', 'Railings'],
          tileSize: '24x24 Mirror Polish',
          tileFixingMethod: 'Adhesive Bed',
          tileGroutType: 'Epoxy Grout',
          gypsumType: 'False Ceiling',
          gypsumDesignStyle: 'Tray Cove LED',
          extraTreatments: {
            int_salt: {mode: 'Extra', qty: '250', unit: 'SFT', rate: '12', notes: 'Ground wall'},
            wp_crk: {mode: 'Extra', qty: '60', unit: 'RFT', rate: '45', notes: 'Parapet joint'},
          },
          workResponsibilities: {
            int: {materialBy: 'COLOUR CAT', labourBy: 'COLOUR CAT', shadeTestPatch: 'Yes'},
          },
          packageTerms: {
            'Package 1': {
              waterBy: 'Client',
              powerBy: 'Client',
              durationDays: '21',
              warrantyType: '2 years conditional',
              validityDays: '30',
            },
          },
        },
      },
      settings: DEFAULT_DOC_SETTINGS,
    });

    const serialized = JSON.stringify(built.pages);
    assert.ok(serialized.includes('Distemper 2 Coats'));
    assert.ok(serialized.includes('Grills, Railings'));
    assert.ok(serialized.includes('24x24 Mirror Polish'));
    assert.ok(serialized.includes('Adhesive Bed'));
    assert.ok(serialized.includes('Epoxy Grout'));
    assert.ok(serialized.includes('Tray Cove LED'));
    assert.ok(serialized.includes('Ground wall'));
    assert.ok(serialized.includes('Parapet joint'));
    assert.ok(serialized.includes('Water: Client'));
    assert.ok(serialized.includes('Duration: 21 days'));
  });

  it('ISS-10: Quick Entry parser extracts BN & EN fields accurately and preserves unparsed lines in skipped', () => {
    const bn = parseQuickEntryText(`${QUICK_ENTRY_SAMPLE_BN}\nঅজানা লাইন এখানে`);
    assert.equal(bn.patchAnswers.client, 'পিটু বড়ুয়া');
    assert.equal(bn.patchAnswers.phone, '01712345678');
    assert.equal(bn.patchAnswers.floors, '5');
    assert.equal(bn.patchV2.flatCount, '8');
    assert.equal(bn.patchAutoCalc.suggestedLumpSum, 155000);
    assert.equal(bn.patchAutoCalc.discount, 5000);
    assert.equal(bn.patchAutoCalc.vatPct, 5);
    assert.deepEqual(bn.skipped, ['অজানা লাইন এখানে']);

    const en = parseQuickEntryText(QUICK_ENTRY_SAMPLE_EN);
    assert.equal(en.patchAnswers.client, 'Pitu Barua');
    assert.equal(en.patchAnswers.grand, '1,55,000');
    assert.equal(en.skipped.length, 0);
  });

  it('ISS-11: HTML sanitizer blocks XSS tags, event handlers, javascript: URLs & unsafe CSS while preserving safe HTML', () => {
    const dirty =
      '<p style="color: #0F3557; background-image: url(javascript:alert(1)); width: expression(alert(1))">Safe <strong>Text</strong></p>' +
      '<script>alert(1)</script>' +
      '<svg onload="alert(1)"><circle /></svg>' +
      '<math><mi>x</mi></math>' +
      '<template><img src=x onerror=alert(1)></template>' +
      '<a href="javascript:alert(1)" onclick="hack()" formaction="http://evil.test">BadLink</a>' +
      '<img src="data:image/png;base64,iVBORw0KGgo=" onerror="alert(2)" />';

    const clean = sanitizeEditorHtml(dirty);
    assert.ok(!/<script|<svg|<math|<template/i.test(clean), 'Dangerous tags must be removed');
    assert.ok(!/onerror|onclick|onload|formaction/i.test(clean), 'Event handlers & formaction must be stripped');
    assert.ok(!/javascript:|expression\(|url\(/i.test(clean), 'Unsafe URLs and CSS functions must be stripped');
    assert.ok(clean.includes('color: #0F3557'));
    assert.ok(clean.includes('<strong>Text</strong>'));
    assert.ok(clean.includes('data:image/png;base64,iVBORw0KGgo='));
  });
});
