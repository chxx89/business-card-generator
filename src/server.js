import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright';
import { pinyin } from 'pinyin';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, '../public')));

const CARD_WIDTH = 398;
const CARD_HEIGHT = 651;
const EXPORT_SCALE = 3;

function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function getSafeFileName(data) {
  const cnName = String(data.cnName || '').trim();
  const enName = String(data.enName || '').trim();

  if (cnName) {
    const py = pinyin(cnName, {
      style: 'normal'
    })
      .flat()
      .join('-')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '')
      .replace(/^-+|-+$/g, '');

    if (py) return py;
  }

  if (enName) {
    return enName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  return 'business-card';
}

function renderCardHTML(data) {
  const scale = String(data.scale || '3') === '2' ? '2' : '3';
  const bgSrc = scale === '2' ? '/assets/bg@2x.png' : '/assets/bg@3x.png';
  const cnName = escapeHtml(data.cnName || '姓名');
  const enName = escapeHtml(data.enName || '');
  const title = escapeHtml(data.title || 'Title');
  const phone = escapeHtml(data.phone || '138 0000 0000');
  const emailPrefix = escapeHtml(data.emailPrefix || 'name');
  const emailSuffix = escapeHtml(data.emailSuffix || '@roleage.ai');

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <link rel="stylesheet" href="/style.css" />
</head>
<body>
  <main class="card" id="card">
    <img class="card-bg" src="${bgSrc}" />

    <section class="identity-block">
      <div class="cn-name">${cnName}</div>
      <div class="meta-block">
        <div class="en-name ${enName ? '' : 'is-empty'}">${enName || '&nbsp;'}</div>
        <div class="title">${title}</div>
      </div>
    </section>

    <section class="contact-block">
      <div class="phone">${phone}</div>
      <div class="email-row">
        <span class="email-prefix">${emailPrefix}</span><span class="email-suffix">${emailSuffix}</span>
      </div>
    </section>
  </main>
</body>
</html>`;
}

app.get('/', (req, res) => {
  res.type('html').send(`<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>Business Card Generator</title>
  <style>
    body {
      margin: 0;
      padding: 32px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: #f5f5f7;
      color: #111;
    }

    .layout {
      display: flex;
      gap: 32px;
      align-items: flex-start;
    }

    .panel {
      width: 320px;
      padding: 24px;
      background: #fff;
      border-radius: 16px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.08);
    }

    h1 {
      margin-top: 0;
      font-size: 24px;
    }

    label {
      display: block;
      margin-top: 16px;
      font-size: 13px;
      font-weight: 600;
    }

    input {
      width: 100%;
      box-sizing: border-box;
      margin-top: 6px;
      padding: 10px 12px;
      border: 1px solid #ddd;
      border-radius: 8px;
      font-size: 14px;
    }

    .hint {
      margin-top: 4px;
      font-size: 12px;
      color: #888;
    }

    a.button {
      display: inline-block;
      margin-top: 20px;
      padding: 10px 14px;
      border: 0;
      border-radius: 999px;
      background: #6F00FF;
      color: #fff;
      font-size: 14px;
      text-decoration: none;
      cursor: pointer;
    }

    iframe {
      width: ${CARD_WIDTH}px;
      height: ${CARD_HEIGHT}px;
      border: 0;
      background: transparent;
    }
  </style>
</head>
<body>
  <h1>Business Card Generator</h1>

  <div class="layout">
    <div class="panel">
      <label>中文名</label>
      <input id="cnName" maxlength="5" value="姓名" />
      <div class="hint">最多 5 个汉字</div>

      <label>英文名</label>
      <input id="enName" maxlength="24" value="English Name" />
      <div class="hint">可为空，最多 24 个字符</div>

      <label>职务 最好是英文</label>
      <input id="title" maxlength="32" value="Job Title" />
      <div class="hint">最多 32 个字符</div>

      <label>邮箱前缀</label>
      <input id="emailPrefix" maxlength="24" value="name" />
      <div class="hint">只填 @roleage.ai 前面的部分</div>

      <label>手机号</label>
      <input id="phone" maxlength="24" value="138 0000 0000" />
      <div class="hint">中国手机号会自动格式化为 3+4+4；国际号码可保留 +、空格、-</div>

      <a class="button" id="download2x" href="#">导出 2x PNG</a>
      <a class="button" id="download3x" href="#">导出 3x PNG</a>
      <a class="button" id="downloadJpg" href="#">轻量 JPG</a>
    </div>

    <div>
      <iframe id="preview"></iframe>
    </div>
  </div>

  <script>
    const fields = ["cnName", "enName", "title", "emailPrefix", "phone"];
    const preview = document.getElementById("preview");
    const download2x = document.getElementById("download2x");
    const download3x = document.getElementById("download3x");
    const downloadJpg = document.getElementById("downloadJpg");

    function cleanPhone(value) {
      const cleaned = value.replace(/[^0-9+\\-\\s]/g, "");
      const digitsOnly = cleaned.replace(/\\D/g, "");

      // 中国大陆手机号：11位纯数字，自动格式化为 3+4+4
      if (digitsOnly.length === 11 && !cleaned.includes("+")) {
        return digitsOnly.replace(
          /(\\d{3})(\\d{4})(\\d{4})/,
          "$1 $2 $3"
        );
      }

      return cleaned;
    }

    function cleanEmailPrefix(value) {
      return value.replace(/[^a-zA-Z0-9._-]/g, "");
    }

    function buildParams() {
      const cnName = document.getElementById("cnName").value.trim();
      const enName = document.getElementById("enName").value.trim();
      const title = document.getElementById("title").value.trim();

      const emailPrefix = cleanEmailPrefix(
        document.getElementById("emailPrefix").value.trim()
      );

      const phone = cleanPhone(
        document.getElementById("phone").value.trim()
      );

      document.getElementById("emailPrefix").value = emailPrefix;
      document.getElementById("phone").value = phone;

      return new URLSearchParams({
        cnName,
        enName,
        title,
        emailPrefix,
        phone
      }).toString();
    }

    function update() {
      const params = buildParams();
      preview.src = "/card?" + params;
      download2x.href = "/export?scale=2&" + params;
      download3x.href = "/export?scale=3&" + params;
      downloadJpg.href = "/export?scale=2&format=jpg&" + params;
    }

    fields.forEach(id => {
      document.getElementById(id).addEventListener("input", update);
    });

    update();
  </script>
</body>
</html>`);
});

app.get('/card', (req, res) => {
  res.type('html').send(renderCardHTML(req.query));
});

app.get('/export', async (req, res) => {
  console.log('EXPORT HIT:', req.query);

  const format = String(req.query.format || 'png');

  const exportScale =
    format === 'jpg'
      ? 2
      : String(req.query.scale || '3') === '2'
        ? 2
        : 3;
  const browser = await chromium.launch({ headless: true });

  try {
    const page = await browser.newPage({
      viewport: {
        width: CARD_WIDTH,
        height: CARD_HEIGHT
      },
      deviceScaleFactor: exportScale
    });

    const url = `http://localhost:${PORT}/card?${new URLSearchParams(req.query).toString()}`;

    await page.goto(url, { waitUntil: 'networkidle' });

    const rawBuffer = await page.locator('#card').screenshot({
      type: 'png'
    });

    let imageBuffer;
    let extension;
    let contentType;

    if (format === 'jpg') {
      imageBuffer = await sharp(rawBuffer)
        .jpeg({
          quality: 84,
          mozjpeg: true
        })
        .toBuffer();

      extension = 'jpg';
      contentType = 'image/jpeg';
    } else {
      imageBuffer = rawBuffer;
      extension = 'png';
      contentType = 'image/png';
    }

    const fileName = `${getSafeFileName(req.query)}-business-card@${exportScale}x.${extension}`;

    console.log('Download filename:', fileName);

    res.setHeader('Content-Type', contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
    );

    res.send(imageBuffer);
  } finally {
    await browser.close();
  }
});

app.listen(PORT, () => {
  console.log(`Business card generator running at http://localhost:${PORT}`);
  console.log('SERVER VERSION: filename-test-2026-05-09');
});