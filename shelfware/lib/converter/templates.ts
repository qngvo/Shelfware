import type { HtmlTemplate } from './types.ts';

export const HTML_TEMPLATES: HtmlTemplate[] = [
  {
    id: 'quarterly-review',
    name: 'Quarterly Product Review',
    category: 'Executive Deck',
    description: 'Clean 4-slide business review featuring a cover slide, KPI metric cards, inline SVG trend chart, roadmap table, and milestone checklist.',
    slideCount: 4,
    aspectRatio: '16:9',
    accentHex: '#1D4ED8',
    previewSummary: ['Cover slide', 'KPI cards + SVG chart', 'Roadmap table', 'Key priorities'],
    html: `<style>
  .slide {
    width: 1280px;
    height: 720px;
    position: relative;
    overflow: hidden;
    padding: 56px 64px;
    display: flex;
    flex-direction: column;
    font-family: "DM Sans", "Plus Jakarta Sans", sans-serif;
    background: #ffffff;
    color: #0f172a;
  }
  .cover {
    background: linear-gradient(135deg, #0f172a 0%, #1e293b 58%, #1d4ed8 100%);
    color: #ffffff;
    justify-content: center;
  }
  .kicker {
    font-size: 14px;
    font-weight: 600;
    letter-spacing: 0.08em;
    color: #93c5fd;
    margin: 0 0 18px 0;
  }
  .kicker-light {
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.06em;
    color: #1d4ed8;
    margin: 0 0 8px 0;
  }
  .cover h1 {
    font-size: 62px;
    line-height: 1.08;
    font-weight: 700;
    margin: 0 0 22px 0;
    max-width: 820px;
    color: #ffffff;
  }
  .cover p.subtitle {
    font-size: 22px;
    line-height: 1.45;
    color: #cbd5e1;
    max-width: 680px;
    margin: 0 0 40px 0;
  }
  .meta-row {
    display: flex;
    gap: 32px;
    padding-top: 24px;
    border-top: 1px solid rgba(255,255,255,0.22);
    font-size: 15px;
    color: #e2e8f0;
  }
  .slide-title {
    font-size: 36px;
    line-height: 1.15;
    font-weight: 700;
    margin: 0 0 10px 0;
    color: #0f172a;
  }
  .slide-lead {
    font-size: 17px;
    line-height: 1.45;
    color: #475569;
    margin: 0 0 28px 0;
    max-width: 760px;
  }
  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 20px;
    margin-bottom: 24px;
  }
  .kpi-card {
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    padding: 22px 24px;
  }
  .kpi-label {
    font-size: 13px;
    color: #64748b;
    margin: 0 0 8px 0;
  }
  .kpi-value {
    font-size: 40px;
    font-weight: 700;
    color: #0f172a;
    margin: 0 0 6px 0;
  }
  .kpi-delta {
    font-size: 13px;
    font-weight: 600;
    color: #15803d;
    margin: 0;
  }
  .chart-card {
    background: #ffffff;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    padding: 20px 24px;
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .chart-title {
    font-size: 15px;
    font-weight: 600;
    color: #0f172a;
    margin: 0 0 10px 0;
  }
  table.roadmap {
    width: 100%;
    border-collapse: collapse;
    font-size: 15px;
    margin-top: 8px;
  }
  table.roadmap th {
    background: #0f172a;
    color: #ffffff;
    text-align: left;
    padding: 14px 16px;
    font-weight: 600;
    font-size: 13px;
  }
  table.roadmap td {
    padding: 16px;
    border-bottom: 1px solid #e2e8f0;
    color: #1e293b;
  }
  table.roadmap tr.alt td {
    background: #f8fafc;
  }
  .two-col {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 28px;
    flex: 1;
  }
  .panel {
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    padding: 28px 30px;
  }
  .panel h3 {
    font-size: 20px;
    font-weight: 700;
    margin: 0 0 16px 0;
    color: #0f172a;
  }
  .panel ul {
    margin: 0;
    padding-left: 20px;
    font-size: 16px;
    line-height: 1.75;
    color: #334155;
  }
  .panel-dark {
    background: #0f172a;
    border: 1px solid #1e293b;
    color: #ffffff;
  }
  .panel-dark h3 {
    color: #ffffff;
  }
  .panel-dark ul {
    color: #cbd5e1;
  }
  .footer-bar {
    margin-top: auto;
    padding-top: 14px;
    border-top: 1px solid #e2e8f0;
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    color: #64748b;
  }
</style>

<section class="slide cover" data-notes="Open with key Q4 product momentum and highlight our net retention growth.">
  <p class="kicker">NORTHSTAR SOFTWARE · Q4 2026</p>
  <h1>Quarterly Product &amp; Growth Review</h1>
  <p class="subtitle">Key milestones, revenue expansion metrics, and Q1 2027 platform priorities across enterprise workflows.</p>
  <div class="meta-row">
    <span>Prepared by Product Strategy</span>
    <span>December 2026</span>
    <span>Confidential — Internal Distribution</span>
  </div>
</section>

<section class="slide" data-notes="Highlight ARR crossing $18.4M and steady growth in enterprise seats.">
  <p class="kicker-light">01. Performance Snapshot</p>
  <h2 class="slide-title">Recurring revenue accelerated in Q4</h2>
  <p class="slide-lead">Enterprise expansion and self-serve conversion gains lifted net dollar retention to 124% while reducing onboarding cycle times.</p>

  <div class="kpi-grid">
    <div class="kpi-card">
      <p class="kpi-label">Annual Recurring Revenue</p>
      <p class="kpi-value">$18.4M</p>
      <p class="kpi-delta">+34% year over year</p>
    </div>
    <div class="kpi-card">
      <p class="kpi-label">Net Dollar Retention</p>
      <p class="kpi-value">124%</p>
      <p class="kpi-delta">+6 pts vs. Q3 2026</p>
    </div>
    <div class="kpi-card">
      <p class="kpi-label">Active Enterprise Teams</p>
      <p class="kpi-value">412</p>
      <p class="kpi-delta">+58 net new accounts</p>
    </div>
  </div>

  <div class="chart-card">
    <p class="chart-title">Quarterly ARR Progression ($ Millions, FY 2026)</p>
    <svg viewBox="0 -14 920 192" width="920" height="192" aria-label="Quarterly ARR bar chart">
      <line x1="50" y1="140" x2="890" y2="140" stroke="#cbd5e1" stroke-width="1.5"/>
      <line x1="50" y1="95" x2="890" y2="95" stroke="#f1f5f9" stroke-width="1"/>
      <line x1="50" y1="50" x2="890" y2="50" stroke="#f1f5f9" stroke-width="1"/>
      <rect x="95" y="78" width="110" height="62" rx="6" fill="#bfdbfe"/>
      <text x="150" y="68" text-anchor="middle" font-size="14" font-weight="600" fill="#1e293b">$11.2M</text>
      <text x="150" y="162" text-anchor="middle" font-size="13" fill="#64748b">Q1 2026</text>

      <rect x="295" y="60" width="110" height="80" rx="6" fill="#93c5fd"/>
      <text x="350" y="50" text-anchor="middle" font-size="14" font-weight="600" fill="#1e293b">$13.7M</text>
      <text x="350" y="162" text-anchor="middle" font-size="13" fill="#64748b">Q2 2026</text>

      <rect x="495" y="42" width="110" height="98" rx="6" fill="#3b82f6"/>
      <text x="550" y="32" text-anchor="middle" font-size="14" font-weight="600" fill="#1e293b">$15.9M</text>
      <text x="550" y="162" text-anchor="middle" font-size="13" fill="#64748b">Q3 2026</text>

      <rect x="695" y="24" width="110" height="116" rx="6" fill="#1d4ed8"/>
      <text x="750" y="14" text-anchor="middle" font-size="14" font-weight="700" fill="#1d4ed8">$18.4M</text>
      <text x="750" y="162" text-anchor="middle" font-size="13" fill="#0f172a" font-weight="600">Q4 2026</text>
    </svg>
  </div>

  <div class="footer-bar">
    <span>Northstar Software · Q4 Review</span>
    <span>Slide 02</span>
  </div>
</section>

<section class="slide" data-notes="Walk through delivery status and call out the SSO migration completion.">
  <p class="kicker-light">02. Delivery Roadmap</p>
  <h2 class="slide-title">Core initiative status across teams</h2>
  <p class="slide-lead">All P0 reliability and security deliverables shipped on schedule. Two workflow enhancements roll into Q1 beta.</p>

  <table class="roadmap">
    <thead>
      <tr>
        <th style="width: 30%;">Initiative</th>
        <th style="width: 18%;">Owner</th>
        <th style="width: 16%;">Target</th>
        <th style="width: 16%;">Status</th>
        <th style="width: 20%;">Customer Impact</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>Workspace SSO &amp; SCIM</strong></td>
        <td>Identity Team</td>
        <td>Nov 2026</td>
        <td>Shipped</td>
        <td>Unlocked 18 enterprise deals</td>
      </tr>
      <tr class="alt">
        <td><strong>Export Engine Redesign</strong></td>
        <td>Document Core</td>
        <td>Dec 2026</td>
        <td>Shipped</td>
        <td>3.2x faster batch output</td>
      </tr>
      <tr>
        <td><strong>Audit Log Retention API</strong></td>
        <td>Platform Infra</td>
        <td>Jan 2027</td>
        <td>In Beta</td>
        <td>24 design partners active</td>
      </tr>
      <tr class="alt">
        <td><strong>Custom Role Permissions</strong></td>
        <td>Security Guild</td>
        <td>Feb 2027</td>
        <td>In Progress</td>
        <td>Top request for finance</td>
      </tr>
      <tr>
        <td><strong>Regional EU Data Residency</strong></td>
        <td>Cloud Ops</td>
        <td>Mar 2027</td>
        <td>Planned</td>
        <td>Required for DACH expansion</td>
      </tr>
    </tbody>
  </table>

  <div class="footer-bar">
    <span>Northstar Software · Q4 Review</span>
    <span>Slide 03</span>
  </div>
</section>

<section class="slide" data-notes="Close with the three decisions needed from leadership before January kickoff.">
  <p class="kicker-light">03. Next Quarter</p>
  <h2 class="slide-title">Q1 2027 priorities &amp; decisions</h2>
  <p class="slide-lead">Focusing engineering capacity on enterprise readiness and faster time-to-value for mid-market teams.</p>

  <div class="two-col">
    <div class="panel">
      <h3>Key Engineering Objectives</h3>
      <ul>
        <li>Complete EU Frankfurt region deployment and customer migration tooling</li>
        <li>Launch granular workspace roles across analytics and billing modules</li>
        <li>Cut median import latency under 1.2 seconds for 50-page documents</li>
        <li>Publish versioned webhook schemas for partner ERP integrations</li>
      </ul>
    </div>
    <div class="panel panel-dark">
      <h3>Leadership Decisions Needed</h3>
      <ul>
        <li>Approve 4 additional backend engineering hires for the Platform group</li>
        <li>Confirm pricing tier adjustments for multi-region compliance plans</li>
        <li>Lock Q1 customer summit venue and keynote agenda by January 15</li>
        <li>Sign off on SOC 2 Type II auditor renewal for fiscal 2027</li>
      </ul>
    </div>
  </div>

  <div class="footer-bar">
    <span>Northstar Software · Q4 Review</span>
    <span>Slide 04</span>
  </div>
</section>`,
  },
  {
    id: 'startup-pitch',
    name: 'Series A Pitch Deck',
    category: 'Fundraising',
    description: 'High-contrast 4-slide investor deck with bold editorial hierarchy, problem/solution framing, pricing tier table, and capital allocation.',
    slideCount: 4,
    aspectRatio: '16:9',
    accentHex: '#0F766E',
    previewSummary: ['Investor cover', 'Problem vs. solution', 'Pricing tiers table', 'Use of funds'],
    html: `<style>
  .slide {
    width: 1280px;
    height: 720px;
    position: relative;
    padding: 58px 66px;
    display: flex;
    flex-direction: column;
    font-family: "Plus Jakarta Sans", "DM Sans", sans-serif;
    background: #ffffff;
    color: #0f172a;
  }
  .hero {
    background: linear-gradient(125deg, #042f2e 0%, #0f766e 100%);
    color: #ffffff;
    justify-content: space-between;
  }
  .eyebrow {
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.08em;
    color: #0f766e;
    margin: 0 0 10px 0;
  }
  .hero h1 {
    font-size: 68px;
    line-height: 1.05;
    font-weight: 700;
    margin: 0 0 20px 0;
    max-width: 820px;
    color: #ffffff;
  }
  .hero p {
    font-size: 22px;
    line-height: 1.45;
    color: #ccfbf1;
    max-width: 680px;
    margin: 0;
  }
  .hero-stats {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 28px;
    padding-top: 26px;
    border-top: 1px solid rgba(255,255,255,0.22);
  }
  .hero-stats strong {
    display: block;
    font-size: 30px;
    color: #ffffff;
    margin-bottom: 4px;
  }
  .hero-stats span {
    font-size: 14px;
    color: #99f6e4;
  }
  h2 {
    font-size: 38px;
    line-height: 1.15;
    margin: 0 0 12px 0;
    color: #0f172a;
  }
  .lead {
    font-size: 18px;
    color: #475569;
    margin: 0 0 32px 0;
    max-width: 780px;
  }
  .split {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 26px;
    flex: 1;
  }
  .box {
    border: 1px solid #e2e8f0;
    border-radius: 14px;
    padding: 32px;
    background: #f8fafc;
  }
  .box-accent {
    background: #f0fdfa;
    border: 1px solid #99f6e4;
  }
  .box h3 {
    font-size: 22px;
    margin: 0 0 16px 0;
    color: #0f172a;
  }
  .box p {
    font-size: 16px;
    line-height: 1.6;
    color: #334155;
    margin: 0 0 14px 0;
  }
  .box ul {
    padding-left: 20px;
    font-size: 16px;
    line-height: 1.75;
    color: #1e293b;
    margin: 0;
  }
  table.pricing {
    width: 100%;
    border-collapse: collapse;
    margin-top: 12px;
    font-size: 16px;
  }
  table.pricing th {
    background: #0f766e;
    color: #ffffff;
    text-align: left;
    padding: 15px 18px;
    font-size: 14px;
  }
  table.pricing td {
    padding: 18px;
    border-bottom: 1px solid #e2e8f0;
    color: #1e293b;
  }
  table.pricing tr:nth-child(even) td {
    background: #f8fafc;
  }
  .alloc-row {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 22px;
    margin-top: 18px;
  }
  .alloc-card {
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
    padding: 26px;
  }
  .alloc-pct {
    font-size: 46px;
    font-weight: 700;
    color: #0f766e;
    margin: 0 0 8px 0;
  }
  .alloc-card h3 {
    font-size: 19px;
    margin: 0 0 8px 0;
  }
  .alloc-card p {
    font-size: 15px;
    color: #475569;
    line-height: 1.55;
    margin: 0;
  }
</style>

<section class="slide hero">
  <div>
    <p style="color:#99f6e4;font-size:14px;font-weight:600;letter-spacing:0.08em;margin:0 0 18px 0;">CANOPY FREIGHT · SERIES A</p>
    <h1>Automated freight audits for mid-market shippers</h1>
    <p>We reconcile carrier invoices against contracts in seconds, recovering 4.2% of annual parcel and LTL spend automatically.</p>
  </div>
  <div class="hero-stats">
    <div><strong>$4.8M</strong><span>Annualized revenue run rate</span></div>
    <div><strong>190+</strong><span>Active supply chain teams</span></div>
    <div><strong>$1.9B</strong><span>Freight spend audited in 2026</span></div>
  </div>
</section>

<section class="slide">
  <p class="eyebrow">The Opportunity</p>
  <h2>Freight billing errors drain margins quietly</h2>
  <p class="lead">Manual spreadsheet audits miss surcharges, duplicate BOLs, and missed service guarantees every single week.</p>
  <div class="split">
    <div class="box">
      <h3>Today: Manual Audit Bottleneck</h3>
      <p>Finance teams spend 18+ hours per week matching PDF invoices against static carrier rate sheets.</p>
      <ul>
        <li>Up to 6.5% of carrier invoices contain billing discrepancies</li>
        <li>Claims expire before exceptions are caught and filed</li>
        <li>No unified visibility across parcel, LTL, and ocean spend</li>
      </ul>
    </div>
    <div class="box box-accent">
      <h3>Canopy: Real-Time Contract Engine</h3>
      <p>Ingests EDI feeds and PDFs directly, validating every accessorial fee against live carrier tariffs.</p>
      <ul>
        <li>99.4% invoice line-item parsing precision</li>
        <li>Automated dispute packets sent inside claim windows</li>
        <li>Payback achieved inside the first 21 days of onboarding</li>
      </ul>
    </div>
  </div>
</section>

<section class="slide">
  <p class="eyebrow">Business Model</p>
  <h2>Predictable SaaS plus recovery upside</h2>
  <p class="lead">Land with fast invoice audits, expand into procurement benchmarking and network simulation.</p>
  <table class="pricing">
    <thead>
      <tr>
        <th style="width:22%;">Plan Tier</th>
        <th style="width:20%;">Annual Fee</th>
        <th style="width:22%;">Freight Volume</th>
        <th style="width:36%;">Included Capabilities</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>Growth</strong></td>
        <td>$24,000 / yr</td>
        <td>Up to $10M spend</td>
        <td>Parcel &amp; LTL audits, automated claims, Slack alerts</td>
      </tr>
      <tr>
        <td><strong>Enterprise</strong></td>
        <td>$68,000 / yr</td>
        <td>$10M – $75M spend</td>
        <td>ERP integration, custom GL coding, contract renewals</td>
      </tr>
      <tr>
        <td><strong>Global</strong></td>
        <td>Custom</td>
        <td>$75M+ spend</td>
        <td>Multi-entity ocean/air freight, dedicated analyst team</td>
      </tr>
    </tbody>
  </table>
</section>

<section class="slide">
  <p class="eyebrow">Raising $16M Series A</p>
  <h2>Scaling distribution and carrier intelligence</h2>
  <p class="lead">Capital extends runway to 30 months and accelerates our path to $20M ARR by Q4 2028.</p>
  <div class="alloc-row">
    <div class="alloc-card">
      <p class="alloc-pct">45%</p>
      <h3>Product &amp; Engineering</h3>
      <p>Expand automated ocean/air tariff ingestion, predictive lane benchmarking, and SAP/NetSuite connectors.</p>
    </div>
    <div class="alloc-card">
      <p class="alloc-pct">38%</p>
      <h3>Go-To-Market</h3>
      <p>Build dedicated mid-market AE pods, launch ERP partner channel referrals, and grow customer success.</p>
    </div>
    <div class="alloc-card">
      <p class="alloc-pct">17%</p>
      <h3>Operations &amp; Security</h3>
      <p>SOC 2 continuous compliance, carrier API agreements, and international billing support.</p>
    </div>
  </div>
</section>`,
  },
  {
    id: 'research-brief',
    name: 'Editorial Research Brief',
    category: 'Reports',
    description: 'Clean serif + sans editorial report layout with generous whitespace, structured findings table, and key recommendations.',
    slideCount: 3,
    aspectRatio: '16:9',
    accentHex: '#334155',
    previewSummary: ['Editorial cover', 'Findings summary table', 'Actionable recommendations'],
    html: `<style>
  .slide {
    width: 1280px;
    height: 720px;
    position: relative;
    padding: 64px 72px;
    display: flex;
    flex-direction: column;
    font-family: "DM Sans", sans-serif;
    background: #f8fafc;
    color: #0f172a;
  }
  .cover {
    background: #0f172a;
    color: #f8fafc;
    justify-content: center;
  }
  .serif {
    font-family: Georgia, serif;
  }
  .cover h1 {
    font-family: Georgia, serif;
    font-size: 58px;
    line-height: 1.12;
    font-weight: 400;
    margin: 18px 0 24px 0;
    max-width: 900px;
    color: #ffffff;
  }
  .rule {
    width: 72px;
    height: 3px;
    background: #60a5fa;
    margin: 0 0 24px 0;
  }
  table.data {
    width: 100%;
    border-collapse: collapse;
    background: #ffffff;
    border: 1px solid #cbd5e1;
  }
  table.data th {
    text-align: left;
    padding: 14px 18px;
    background: #e2e8f0;
    color: #0f172a;
    font-size: 13px;
    font-weight: 700;
  }
  table.data td {
    padding: 16px 18px;
    border-bottom: 1px solid #e2e8f0;
    font-size: 15px;
    color: #334155;
  }
  .rec-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 24px;
    margin-top: 24px;
  }
  .rec-card {
    background: #ffffff;
    border: 1px solid #cbd5e1;
    border-radius: 8px;
    padding: 26px;
  }
  .num {
    font-family: Georgia, serif;
    font-size: 28px;
    color: #1d4ed8;
    margin: 0 0 10px 0;
  }
</style>

<section class="slide cover">
  <div class="rule"></div>
  <p style="font-size:14px;color:#93c5fd;margin:0;letter-spacing:0.06em;">FIELD RESEARCH BRIEF · ISSUE 14</p>
  <h1>How hybrid teams structure asynchronous design reviews</h1>
  <p style="font-size:20px;line-height:1.5;color:#cbd5e1;max-width:700px;margin:0;">Findings from interviews with 64 product managers, design directors, and staff engineers across distributed organizations.</p>
</section>

<section class="slide">
  <p style="font-size:13px;font-weight:600;color:#475569;margin:0 0 8px 0;">KEY FINDINGS</p>
  <h2 class="serif" style="font-size:38px;font-weight:400;margin:0 0 26px 0;">Comparison of review cadences across team sizes</h2>
  <table class="data">
    <thead>
      <tr>
        <th style="width:24%;">Team Size</th>
        <th style="width:24%;">Primary Format</th>
        <th style="width:18%;">Cycle Time</th>
        <th style="width:34%;">Reported Outcome</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>Small (5–15)</strong></td>
        <td>Recorded walkthroughs</td>
        <td>1.4 days</td>
        <td>Fastest consensus with fewest recurring meetings</td>
      </tr>
      <tr>
        <td><strong>Growth (16–60)</strong></td>
        <td>Weekly annotated deck</td>
        <td>2.8 days</td>
        <td>Strong cross-functional visibility on scope shifts</td>
      </tr>
      <tr>
        <td><strong>Enterprise (60+)</strong></td>
        <td>Tiered async sign-off</td>
        <td>4.6 days</td>
        <td>Clear audit trail for legal and accessibility checks</td>
      </tr>
    </tbody>
  </table>
</section>

<section class="slide">
  <p style="font-size:13px;font-weight:600;color:#475569;margin:0 0 8px 0;">RECOMMENDATIONS</p>
  <h2 class="serif" style="font-size:38px;font-weight:400;margin:0 0 10px 0;">Three habits of high-velocity critique teams</h2>
  <div class="rec-grid">
    <div class="rec-card">
      <p class="num">01</p>
      <h3 style="font-size:19px;margin:0 0 10px 0;">Separate context from asks</h3>
      <p style="font-size:15px;line-height:1.6;color:#475569;margin:0;">Open every brief with the user constraint and decision deadline before presenting visual concepts.</p>
    </div>
    <div class="rec-card">
      <p class="num">02</p>
      <h3 style="font-size:19px;margin:0 0 10px 0;">Time-box async comments</h3>
      <p style="font-size:15px;line-height:1.6;color:#475569;margin:0;">Close open threads within 24 hours and convert unresolved trade-offs into a focused 15-minute huddle.</p>
    </div>
    <div class="rec-card">
      <p class="num">03</p>
      <h3 style="font-size:19px;margin:0 0 10px 0;">Archive decision logs</h3>
      <p style="font-size:15px;line-height:1.6;color:#475569;margin:0;">Capture rejected options alongside final choices so new teammates avoid repeating old debates.</p>
    </div>
  </div>
</section>`,
  },
  {
    id: 'single-slide-brief',
    name: 'One-Page Executive Summary',
    category: 'Single Slide',
    description: 'Compact 4:3 executive brief demonstrating single-slide conversion with structured callout boxes and crisp typography.',
    slideCount: 1,
    aspectRatio: '4:3',
    accentHex: '#4338CA',
    previewSummary: ['Single 4:3 slide', 'Executive metrics', 'Two-column summary'],
    html: `<style>
  .slide {
    width: 1024px;
    height: 768px;
    padding: 52px 56px;
    background: #ffffff;
    font-family: "DM Sans", sans-serif;
    display: flex;
    flex-direction: column;
    color: #0f172a;
  }
  .banner {
    background: #4338ca;
    color: #ffffff;
    border-radius: 12px;
    padding: 28px 34px;
    margin-bottom: 26px;
  }
  .banner h1 {
    font-size: 34px;
    margin: 0 0 8px 0;
    color: #ffffff;
  }
  .banner p {
    font-size: 16px;
    color: #e0e7ff;
    margin: 0;
  }
  .metrics {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 18px;
    margin-bottom: 24px;
  }
  .m-card {
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 10px;
    padding: 18px 20px;
  }
  .cols {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 22px;
    flex: 1;
  }
  .col {
    border: 1px solid #e2e8f0;
    border-radius: 10px;
    padding: 22px 24px;
  }
  .col h2 {
    font-size: 18px;
    margin: 0 0 12px 0;
    color: #0f172a;
  }
  .col ul {
    margin: 0;
    padding-left: 18px;
    line-height: 1.7;
    font-size: 15px;
    color: #334155;
  }
</style>

<section class="slide">
  <div class="banner">
    <h1>Project Harbor: Migration Readiness</h1>
    <p>One-page status brief for Steering Committee · December 2026</p>
  </div>

  <div class="metrics">
    <div class="m-card">
      <p style="font-size:12px;color:#64748b;margin:0 0 6px 0;">Workloads Migrated</p>
      <p style="font-size:32px;font-weight:700;margin:0;color:#0f172a;">78%</p>
    </div>
    <div class="m-card">
      <p style="font-size:12px;color:#64748b;margin:0 0 6px 0;">Cutover Variance</p>
      <p style="font-size:32px;font-weight:700;margin:0;color:#15803d;">-2 days</p>
    </div>
    <div class="m-card">
      <p style="font-size:12px;color:#64748b;margin:0 0 6px 0;">Open Blockers</p>
      <p style="font-size:32px;font-weight:700;margin:0;color:#b45309;">2</p>
    </div>
  </div>

  <div class="cols">
    <div class="col">
      <h2>Completed This Sprint</h2>
      <ul>
        <li>Validated read-replica failover under simulated peak traffic</li>
        <li>Completed billing ledger reconciliation across 14 months</li>
        <li>Trained 42 regional support engineers on new runbooks</li>
        <li>Signed off on DNS cutover rollback procedures</li>
      </ul>
    </div>
    <div class="col">
      <h2>Remaining Actions Before Launch</h2>
      <ul>
        <li>Resolve legacy webhook timeout on European carrier endpoint</li>
        <li>Complete final penetration test remediation verification</li>
        <li>Send customer maintenance window notices by December 28</li>
        <li>Schedule post-cutover war room coverage rotation</li>
      </ul>
    </div>
  </div>
</section>`,
  },
  {
    id: 'system-flow-diagram',
    name: 'Ad Loop & Process Diagram',
    category: 'Diagram Showcase',
    description: 'Flowchart slide styled strictly with external CSS rules, custom properties, white node boxes, dashed connectors, and arrowheads to verify editable diagram conversion.',
    slideCount: 1,
    aspectRatio: '16:9',
    accentHex: '#7C3AED',
    previewSummary: ['CSS-styled flowchart', 'Dashed connectors', 'Arrows & step badges'],
    html: `<style>
  :root {
    --flow-ink: #0f172a;
    --flow-muted: #64748b;
    --flow-purple: #7c3aed;
    --flow-green: #059669;
    --flow-orange: #d97706;
  }
  .slide {
    width: 1280px;
    height: 720px;
    padding: 48px 56px;
    background: #ffffff;
    font-family: "DM Sans", sans-serif;
    display: flex;
    flex-direction: column;
    color: var(--flow-ink);
  }
  .flow-title {
    font-size: 32px;
    line-height: 1.18;
    font-weight: 700;
    margin: 0 0 8px 0;
    color: var(--flow-ink);
  }
  .flow-sub {
    font-size: 15px;
    color: var(--flow-muted);
    margin: 0 0 24px 0;
  }
  .node-box {
    fill: #ffffff;
    stroke: #cbd5e1;
    stroke-width: 1.5;
  }
  .node-title {
    font-size: 14px;
    font-weight: 700;
    fill: #0f172a;
  }
  .node-sub {
    font-size: 11px;
    fill: #64748b;
  }
  .conn-purple {
    fill: none;
    stroke: var(--flow-purple);
    stroke-width: 2;
  }
  .conn-green {
    fill: none;
    stroke: var(--flow-green);
    stroke-width: 2;
    stroke-dasharray: 6 4;
  }
  .conn-orange {
    fill: none;
    stroke: var(--flow-orange);
    stroke-width: 2;
    stroke-dasharray: 6 4;
  }
  .badge-purple {
    fill: #f5f3ff;
    stroke: var(--flow-purple);
    stroke-width: 1.5;
  }
  .badge-green {
    fill: #ecfdf5;
    stroke: var(--flow-green);
    stroke-width: 1.5;
  }
  .badge-orange {
    fill: #fffbeb;
    stroke: var(--flow-orange);
    stroke-width: 1.5;
  }
  .badge-text {
    font-size: 11px;
    font-weight: 700;
    fill: #0f172a;
  }
  .edge-label {
    font-size: 11px;
    fill: #334155;
    font-weight: 500;
  }
</style>

<section class="slide">
  <h1 class="flow-title">Platform orchestrates every step from ad sale to venue payout</h1>
  <p class="flow-sub">Exhibit 1 · End-to-end delivery, billing, and reporting loop styled with external CSS classes and variables.</p>

  <svg viewBox="0 0 1160 470" width="1160" height="470" aria-label="Ad platform workflow diagram">
    <defs>
      <marker id="arrow-p" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M 0 0 L 10 5 L 0 10 z" fill="#7c3aed" />
      </marker>
      <marker id="arrow-g" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M 0 0 L 10 5 L 0 10 z" fill="#059669" />
      </marker>
      <marker id="arrow-o" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M 0 0 L 10 5 L 0 10 z" fill="#d97706" />
      </marker>
    </defs>

    <!-- Connectors -->
    <path class="conn-purple" d="M 220 120 H 330 V 225 H 410" marker-end="url(#arrow-p)" />
    <path class="conn-green" d="M 410 255 H 300 V 145 H 220" marker-end="url(#arrow-g)" />
    <path class="conn-purple" d="M 220 350 H 330 V 265 H 410" marker-end="url(#arrow-p)" />
    <path class="conn-purple" d="M 600 240 H 710" marker-end="url(#arrow-p)" />
    <path class="conn-purple" d="M 900 240 H 970" marker-end="url(#arrow-p)" />
    <path class="conn-orange" d="M 505 180 V 55 H 125 V 70" marker-end="url(#arrow-o)" />
    <path class="conn-green" d="M 505 300 V 395 H 710" marker-end="url(#arrow-g)" />

    <!-- Nodes -->
    <rect class="node-box" x="30" y="75" width="190" height="90" rx="10" />
    <text class="node-title" x="125" y="114" text-anchor="middle">Advertisers</text>
    <text class="node-sub" x="125" y="136" text-anchor="middle">Direct campaign buyers</text>

    <rect class="node-box" x="30" y="305" width="190" height="90" rx="10" />
    <text class="node-title" x="125" y="344" text-anchor="middle">Ad Exchanges</text>
    <text class="node-sub" x="125" y="366" text-anchor="middle">Programmatic DSP demand</text>

    <rect class="node-box" x="410" y="180" width="190" height="120" rx="10" />
    <text class="node-title" x="505" y="232" text-anchor="middle">Core Platform</text>
    <text class="node-sub" x="505" y="256" text-anchor="middle">Scheduling &amp; settlement</text>

    <rect class="node-box" x="710" y="190" width="190" height="100" rx="10" />
    <text class="node-title" x="805" y="234" text-anchor="middle">Edge Box</text>
    <text class="node-sub" x="805" y="256" text-anchor="middle">Venue hardware node</text>

    <rect class="node-box" x="970" y="190" width="160" height="100" rx="10" />
    <text class="node-title" x="1050" y="234" text-anchor="middle">Venue TVs</text>
    <text class="node-sub" x="1050" y="256" text-anchor="middle">Live display loop</text>

    <rect class="node-box" x="710" y="345" width="190" height="90" rx="10" />
    <text class="node-title" x="805" y="384" text-anchor="middle">Venue Owners</text>
    <text class="node-sub" x="805" y="406" text-anchor="middle">Monthly payout share</text>

    <!-- Step Badges -->
    <circle class="badge-purple" cx="275" cy="120" r="14" />
    <text class="badge-text" x="275" y="124" text-anchor="middle">1</text>

    <circle class="badge-green" cx="275" cy="255" r="14" />
    <text class="badge-text" x="275" y="259" text-anchor="middle">2</text>

    <circle class="badge-purple" cx="655" cy="240" r="14" />
    <text class="badge-text" x="655" y="244" text-anchor="middle">3</text>

    <circle class="badge-purple" cx="935" cy="240" r="14" />
    <text class="badge-text" x="935" y="244" text-anchor="middle">4</text>

    <circle class="badge-orange" cx="310" cy="55" r="14" />
    <text class="badge-text" x="310" y="59" text-anchor="middle">5</text>

    <circle class="badge-green" cx="505" cy="348" r="14" />
    <text class="badge-text" x="505" y="352" text-anchor="middle">6</text>

    <!-- Labels -->
    <text class="edge-label" x="330" y="40" text-anchor="middle">Proof of play &amp; campaign reports</text>
    <text class="edge-label" x="655" y="216" text-anchor="middle">Ad payload</text>
    <text class="edge-label" x="605" y="415" text-anchor="middle">Net payout share</text>

    <!-- Legend -->
    <line class="conn-purple" x1="30" y1="448" x2="72" y2="448" />
    <text class="edge-label" x="82" y="452">Content</text>
    <line class="conn-green" x1="170" y1="448" x2="212" y2="448" />
    <text class="edge-label" x="222" y="452">Money</text>
    <line class="conn-orange" x1="300" y1="448" x2="342" y2="448" />
    <text class="edge-label" x="352" y="452">Data &amp; reports</text>
  </svg>
</section>`,
  },
];
