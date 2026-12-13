# Logistics Ops

He thong quan ly van tai hang hoa, cho thue xe khong tai xe va kho trung chuyen.
Phien ban nay duoc xay dung theo bo SRS 00-08 va co the chay truc tiep bang Node.js, khong can build step.

## 1. Yeu cau moi truong

- Node.js >= 22.5, khuyen nghi Node.js 22.11.
- npm.
- SQLite dung `node:sqlite`, can chay Node voi `--experimental-sqlite`.
- Windows va macOS deu dung cung cac lenh npm trong file nay.

## 2. Cai dat va chay

```powershell
npm install
npm run reset
npm run seed:ops
npm start
```

Mo `http://localhost:3000`.

`npm run reset` tao lai database UAT co ban trong `data/app.db`.
`npm run seed:ops` them du lieu van hanh mau: don hang, chuyen, thue xe, kho, thanh toan va audit.
Neu da co du lieu van hanh, script se bo qua de tranh ghi de.

Dev mode:

```powershell
npm run dev
```

### Chay giao dien van hanh va tro ly AI

- React demo: `npm --prefix frontend install`, sau do `npm start`.
- Express/EJS + SQLite: `npm run start:legacy`. Lenh nay luon mo EJS, ke ca da co `frontend/dist`.
- AI Python: mo terminal thu hai va chay `npm run ai:py`. Chinh `AI_GATEWAY_URL`,
  `AI_MODEL` va `AI_GATEWAY_KEY` (neu gateway yeu cau) trong `.env`. Khong commit `.env`.
- WAA-02 can `trip_id` co that; WAA-03/04 can `order_id` co that. ID thieu/sai dinh dang
  tra 400; ID khong tim thay tra 404. Khong dung trang thai cho san thay cho ban ghi that.
- Kiem thu nhanh: `node --test tests/ai-runtime-config.test.js`. Kiem thu agent voi gateway
  that: `node scripts/test-agent-az.js` tren co so du lieu demo da seed (khong dung DB that).
  Script doc cau hinh gateway tu `.env` hoac bien moi truong.

## 3. Tai khoan UAT

| Username | Mat khau | Vai tro |
|---|---|---|
| `sal` | `Sal@12345` | SAL, Kinh doanh |
| `dsp` | `Dsp@12345` | DSP, Dieu phoi |
| `whs` | `Whs@12345` | WHS, Kho |
| `fin` | `Fin@12345` | FIN, Tai chinh |
| `mgr` | `Mgr@12345` | MGR, Quan ly |
| `adm` | `Adm@12345` | ADM, Quan tri |
| `dual` | `Dual@12345` | SAL + WHS |
| `locked` | `Locked@12345` | Tai khoan khoa, dung de test tu choi dang nhap |

Day la tai khoan demo. Khong dung mat khau nay trong moi truong production.

## 4. Cac lenh kiem thu

```powershell
# Test domain, RBAC, nghiep vu, NFR va 3 E2E co ban
npm test

# Smoke HTTP cho cac vai tro va route
npm run test:smoke

# Upload/download evidence, magic bytes, gioi han 5 MB, NFR-07
npm run test:evidence

# Luong cong khai: tao yeu cau, idempotency, token tra cuu, BR-18
npm run test:public

# E2E-01 qua HTTP/UI: SAL -> DSP -> FIN -> audit
npm run test:e2e:ui

# Probe HTTP tai hien loi (tu dung server tam + DB tam, khong cham port 3000)
node --experimental-sqlite scripts/qa-probe.js
```

Thu tu chay dung (bat buoc tu DB sach):

```powershell
npm run reset        # tao lai schema + du lieu toi thieu
npm run seed:ops     # BAT BUOC truoc test:evidence / test:e2e:ui
npm test
npm run test:smoke
npm run test:evidence
npm run test:public
npm run test:e2e:ui
node --experimental-sqlite scripts/qa-probe.js
```

`test:evidence` va `test:e2e:ui` can du lieu van hanh co san (chuyen, don, kho, thanh toan),
nen phai chay `npm run seed:ops` truoc. Tren DB vua `npm run reset` (chua `seed:ops`)
`test:evidence` se bao thieu du lieu (vi du "khong co chuyen nao") chu khong phai loi san pham.
`npm test`, `test:smoke`, `test:public` va `qa-probe` tu tao du lieu rieng nen khong phu thuoc thu tu.

Ket qua da xac nhan trong ban giao nay:

- `npm test`: 51/51 PASS (gom REG-01..REG-10 chong hoi quy cho cac loi da sua).
- Smoke HTTP: 54/54 PASS.
- Evidence HTTP: 15/15 PASS.
- Public flow HTTP: 18/18 PASS.
- Internal E2E UI: 34/34 PASS.
- Probe HTTP (`scripts/qa-probe.js`): 28/29 PASS + 1 KNOWN-GAP (`ADM-03-CATALOG`, xem
  `reports/qa-audit.md` muc 8.7), 0 FAIL, exit code 0.
- Browser visual check: public 390px va noi bo 1366x768.

Known gap: `ADM-03` (quan ly danh muc dich vu) chua trien khai. Probe bao `KNOWN-GAP`
chu khong bao `PASS` va khong lam exit code khac 0. Theo SRS-08 muc 7 (Must), du an
**chua du dieu kien go-live** cho toi khi ADM-03 hoan thanh hoac co bien ban cat pham vi.

Ca 5 bo test HTTP deu di bang form that voi `_csrf` trong body; khong bo test nao dung header
`x-test-bypass-csrf`. Bien `ALLOW_CSRF_TEST_BYPASS` mac dinh TAT o moi moi truong.

Bao cao test chuan duoc ghi vao `reports/test-results.csv` va `reports/test-results.json`.

## 5. Pham vi chinh da co

- 7 nhom vai tro va RBAC theo permission, khong chi an menu tren UI.
- Tien VND luu bang integer, khong dung floating point.
- Lich dung nua-mo `[start, end)`, co kiem tra trung lich va giao dich SQLite.
- Chuyen van tai: phan cong, nhan hang, dang van chuyen, giao hang, hoan tat, su co va gia han.
- Thue xe: dat xe, ban giao, nhan lai, hoan tat.
- Kho: lot, nhap, xuat tung phan, khong cho ton am.
- Thanh toan: khong cho thu vuot cong no; ho tro dao giao dich va audit.
- Public request: idempotency theo `submit_key`, token tra cuu chi luu ban bam.
- Evidence: chi PDF/JPG/PNG, toi da 5 MB, kiem tra magic bytes; file khong duoc static serve.
- Download evidence di qua route co kiem quyen va audit download.
- Audit append-only cho thao tac quan trong.
- CSRF, session cookie httpOnly/sameSite, rate limit dang nhap va header bao mat.

## 6. Cau truc thu muc

- `src/app.js`: khoi tao Express va mount route.
- `src/routes/`: public, auth, sales, dispatch, warehouse, finance, admin, evidence.
- `src/domain/`: nghiep vu va invariant cua tung phan he.
- `src/lib/`: tien, thoi gian, RBAC, audit, validation, auth, idempotency.
- `src/views/`: EJS public va man hinh noi bo.
- `scripts/seed.js`: seed tai khoan, noi dung website, khach hang, xe, tai xe.
- `scripts/seed-ops.js`: seed du lieu van hanh de xem UI.
- `tests/`: test domain/NFR/UAT.
- `data/app.db`: SQLite database local; `data/uploads/`: file evidence local.

## 7. Luu y van hanh

- Khong phuc vu `data/uploads` bang `express.static`. Moi download phai qua `/app/evidence/:id/download`.
- Production can dat `SESSION_SECRET` rieng va bat HTTPS (`NODE_ENV=production`).
- Khong commit `data/app.db`, `data/uploads`, session secret hoac du lieu khach hang that.
- Seed UAT co the tao du lieu mau; chi dung `npm run reset` khi muon xoa database local.
- Neu port 3000 dang bi chiem, chay PowerShell voi `$env:PORT=3001` truoc khi `npm start`, sau do mo port tuong ung.

## 8. Tai lieu nghiem thu

Bo SRS PDF nam trong thu muc goc, gom cac phan van tai, thue xe, kho, thanh toan, quan tri va acceptance/traceability. Cac test va route duoc dat ten theo ma BR/TRN/RNT/PAY/PUB/NEG/NFR trong tai lieu de de doi chieu.

## 9. Ghi chu phat trien

Khong co build step. Sua EJS/domain xong chi can restart server; Node watch co the dung cho dev. Khi thay schema hoac seed, reset database UAT truoc khi chay lai `seed:ops`.
