import { expect, type Page, test } from '@playwright/test';

const HOUR = 3_600_000;
/** 台北的日期，offset 為幾天後 */
const day = (offset = 0) => new Date(Date.now() + (8 + offset * 24) * HOUR).toISOString().slice(0, 10);

const dialog = (page: Page) => page.getByRole('dialog');
const submit = (page: Page) => dialog(page).locator('button[type=submit]').click();
const saved = (page: Page) => expect(dialog(page)).toHaveCount(0);

async function enter(page: Page, role: '主要照顧者' | '居服員') {
  await page.goto('/');
  await page.getByRole('button', { name: `以${role}身分體驗` }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('月');
}

const open = (page: Page, name: string) =>
  page.getByRole('navigation', { name: '主選單' }).getByRole('link', { name, exact: true }).click();

async function openElder(page: Page, name: string) {
  await open(page, '長輩');
  await page.getByRole('link', { name: `查看資料 ${name}` }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

async function planRespite(page: Page, elder: string, from: number, to: number) {
  await open(page, '安排喘息');
  await page.getByLabel('要讓誰接受照顧').selectOption({ label: elder });
  await page.getByRole('button', { name: '已經找好了，直接排時間' }).click();
  await dialog(page).getByLabel('開始日期').fill(day(from));
  await dialog(page).getByLabel('結束日期').fill(day(to));
  await submit(page);
}

/** 送出服藥登記。補登時要自己填時間；測試時間還沒到排定時間時，會多一次提早的確認 */
async function submitDose(page: Page) {
  const time = dialog(page).getByLabel('實際服用時間');
  if ((await time.count()) && !(await time.inputValue())) await time.fill('00:00');
  const response = page.waitForResponse((r) => r.url().includes('/doses') && r.request().method() !== 'GET');
  await submit(page);
  if ((await response).status() === 409) {
    await dialog(page).getByLabel('確認要提早登記').check();
    await submit(page);
  }
  await saved(page);
}

test('新增與過敏欄位相符的藥品時，會警示並要求再次確認', async ({ page }) => {
  await enter(page, '主要照顧者');
  await openElder(page, '陳秀月');
  await page.getByRole('button', { name: '新增藥品' }).click();
  await dialog(page).getByLabel('藥品名稱').fill('盤尼西林膠囊');
  await dialog(page).getByLabel('每次用量').fill('1 顆');
  await submit(page);
  await expect(dialog(page)).toContainText('過敏資料有「盤尼西林」');
  await submit(page); // 沒有勾選確認，仍然不能新增
  await expect(dialog(page)).toContainText('過敏資料有「盤尼西林」');
  await dialog(page)
    .getByLabel(/已向醫師或藥師確認/)
    .check();
  await submit(page);
  await saved(page);
  await expect(page.getByRole('main')).toContainText('盤尼西林膠囊');
});

test('達到「需立即處理」的數值會出現在「今天」最上方', async ({ page }) => {
  await enter(page, '主要照顧者');
  await openElder(page, '陳秀月');
  await page.getByRole('button', { name: '設定血壓的標準' }).click();
  await dialog(page).getByLabel('收縮壓多少以上').fill('200');
  await dialog(page)
    .getByLabel(/由哪位醫師/)
    .fill('示範診所 林醫師');
  await submit(page);
  await saved(page);
  await page.getByRole('button', { name: '新增數值' }).click();
  await dialog(page)
    .getByLabel(/收縮壓/)
    .fill('230');
  await dialog(page)
    .getByLabel(/舒張壓/)
    .fill('130');
  await submit(page);
  await saved(page);
  await open(page, '今天');
  await expect(page.getByRole('main').getByRole('heading').first()).toContainText('需立即處理');
  await expect(page.getByRole('link', { name: /119/ })).toHaveAttribute('href', 'tel:119');
});

test('提早登記服藥需要確認，紀錄顯示排定與實際時間', async ({ page }) => {
  test.skip(new Date(Date.now() + 8 * HOUR).getUTCHours() >= 19, '示範資料的睡前藥排在 21:00，太晚就測不到提早');
  await enter(page, '主要照顧者');
  await page.getByRole('button', { name: /登記已服用：陳秀月 21:00/ }).click();
  await submit(page);
  await expect(dialog(page)).toContainText('提早超過 60 分鐘');
  await dialog(page).getByLabel('確認要提早登記').check();
  await submit(page);
  await saved(page);
  const row = page.getByRole('row').filter({ hasText: '立普妥' });
  await expect(row).toContainText('21:00');
  await expect(row).toContainText(/已服用（實際 \d\d:\d\d）/);
});

test('可記錄拒服、暫停、未服與原因', async ({ page }) => {
  await enter(page, '主要照顧者');
  const row = page.getByRole('row').filter({ hasText: '脈優' });
  await row.getByRole('button', { name: /登記其他結果/ }).click();
  for (const [value, label] of [
    ['REFUSED', '拒服'],
    ['HELD', '暫停'],
    ['NOT_TAKEN', '未服'],
  ] as const) {
    await dialog(page).getByLabel('結果').selectOption(value);
    await dialog(page).getByLabel(/原因/).fill(`${label}的原因`);
    await submitDose(page);
    await expect(row).toContainText(new RegExp(`${label}.*（${label}的原因）`));
    if (value !== 'NOT_TAKEN') await row.getByRole('button', { name: /更正/ }).click();
  }
});

test('居服員完成所有可做的項目後，待辦件數為 0', async ({ page }) => {
  await enter(page, '居服員');
  for (const task of ['陪同散步', '協助洗澡']) {
    await page.getByRole('button', { name: `完成：${task}`, exact: true }).click();
    await expect(page.getByRole('button', { name: `改為未完成：${task}` })).toBeVisible();
  }
  const other = page.getByRole('button', { name: /^登記其他結果/ });
  for (let left = await other.count(); left > 0; left--) {
    await other.first().click();
    await submitDose(page);
    await expect(other).toHaveCount(left - 1);
  }
  await expect(page.getByRole('main')).toContainText('你的事都完成了');
});

test('居服員端只有 3 個主要頁面，且無法從其他入口開啟已移除的功能', async ({ page }) => {
  await enter(page, '居服員');
  await expect(page.getByRole('navigation', { name: '主選單' }).getByRole('link')).toHaveText([
    '今天',
    '照護日誌',
    '長輩',
  ]);
  for (const path of ['/calendar', '/supplies', '/respite', '/resources', '/family', '/assistant', '/more']) {
    await page.goto(path);
    await expect(page.getByRole('main'), path).toContainText('找不到這個頁面');
  }
  const me = await (await page.request.get('/api/auth/me')).json();
  const family = `/api/families/${me.memberships[0].familyId}`;
  for (const path of [`${family}/supplies`, `${family}/respites`, `${family}/members`, '/api/resources']) {
    expect((await page.request.get(path)).status(), path).toBe(403);
  }
});

test('喘息與任務、行程重疊時，儲存前會列出', async ({ page }) => {
  await enter(page, '主要照顧者');
  await planRespite(page, '王金水', 2, 6);
  await expect(dialog(page)).toContainText(/這段期間已有 \d+ 項安排/);
  await expect(dialog(page)).toContainText('預約輔具檢查（任務）');
  await expect(dialog(page)).toContainText('住宿式喘息（喘息）');
  await dialog(page).getByRole('checkbox').check();
  await submit(page);
  await saved(page);
  await expect(page.getByRole('link', { name: '準備交接單' })).toHaveCount(2);
});

test('交接單在開始日之前標示為草稿，兩段喘息各有一份', async ({ page }) => {
  await enter(page, '主要照顧者');
  await planRespite(page, '陳秀月', 0, 0);
  if (await dialog(page).count()) {
    await dialog(page).getByRole('checkbox').check();
    await submit(page);
  }
  await saved(page);
  await planRespite(page, '陳秀月', 70, 71);
  await saved(page);
  await openElder(page, '陳秀月');
  await page.getByRole('link', { name: '交接單' }).click();
  await expect(page.getByRole('main')).toContainText('整理時間：');
  await expect(page.getByRole('heading', { level: 1 })).not.toContainText('草稿');
  await page.getByLabel('哪一段喘息').selectOption({ index: 1 });
  await expect(page.getByRole('heading', { level: 1 })).toContainText('草稿');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('草稿');
});

test('完成已連結耗材的採買任務後，可更新存量', async ({ page }) => {
  await enter(page, '主要照顧者');
  await expect(page.getByRole('main')).toContainText(/看護墊\s*6 片/);
  await page.getByRole('button', { name: '完成：採買看護墊' }).click();
  await dialog(page).getByLabel('看護墊買了幾片？').fill('20');
  await submit(page);
  await saved(page);
  await expect(page.getByRole('main')).toContainText('看護墊加入 20 片');
  await open(page, '耗材');
  await expect(page.getByRole('main')).toContainText('26');
  await open(page, '今天');
  await page.getByRole('button', { name: '改為未完成：採買看護墊' }).click();
  await expect(page.getByRole('main')).toContainText(/看護墊\s*6 片/);
});

test('更正藥品或數值後，過去紀錄不變，且查得到修改紀錄', async ({ page }) => {
  await enter(page, '主要照顧者');
  await openElder(page, '王金水');
  const main = page.getByRole('main');
  await expect(main).toContainText(/醣祿 50 mg（Acarbose）\s*1 顆\s*\d+ 次\s*\d+ 次/);
  await page.getByRole('button', { name: /^修改醣祿/ }).click();
  await dialog(page).getByLabel('每次用量').fill('半顆');
  await submit(page);
  await saved(page);
  await main.getByText('修改紀錄（1）').click();
  await expect(main).toContainText('王淑芬修改，原本是：醣祿 50 mg（Acarbose），1 顆');
  await expect(main).toContainText(/醣祿 50 mg（Acarbose）\s*1 顆\s*\d+ 次\s*\d+ 次/);

  await page.getByRole('button', { name: /^血糖/ }).click();
  await main.getByText('查看每一筆紀錄').click();
  await page.getByRole('button', { name: '更正', exact: true }).first().click();
  await dialog(page).locator('input[name=value]').fill('120');
  await submit(page);
  await saved(page);
  const row = page.getByRole('row').filter({ hasText: '120 mg/dL' });
  await row.getByText('修改紀錄（1）').click();
  await expect(row).toContainText('原本是：126 mg/dL');
});

test('「今天」、服藥紀錄、回診摘要對同一筆用藥的判斷一致', async ({ page }) => {
  await enter(page, '主要照顧者');
  const main = page.getByRole('main');
  await page.getByRole('button', { name: /登記其他結果：陳秀月 08:00 脈優/ }).click();
  await dialog(page).getByLabel('結果').selectOption('REFUSED');
  await dialog(page).getByLabel(/原因/).fill('說會反胃');
  await submitDose(page);
  await expect(main).toContainText('拒服（說會反胃）');
  await openElder(page, '陳秀月');
  await main.getByText('查看每一次紀錄').click();
  await expect(main).toContainText('拒服（說會反胃）');
  const count = /脈優 5 mg（Amlodipine）\s*1 顆\s*(\d+ 次\s*\d+ 次)/;
  const inRecords = count.exec(await main.innerText())?.[1];
  await page.getByRole('link', { name: '回診摘要' }).click();
  await expect(main).toContainText(/拒服 1 次：.*08:00（說會反胃）/);
  expect(inRecords).toBeTruthy();
  expect(count.exec(await main.innerText())?.[1]).toBe(inRecords);
});

test('接手的人看得到上次到現在改了什麼', async ({ page }) => {
  const main = page.getByRole('main');
  await enter(page, '居服員');
  await expect(main).toContainText('你上次來之後的變化');
  await expect(main).toContainText('右耳聽力較差，說話請靠左側。右耳聽力較差。');
  await expect(main).toContainText(
    '立普妥 10 mg（Atorvastatin），1 顆・睡前・每天 21:00立普妥 10 mg（Atorvastatin），1 顆・晚餐後・每天 21:00',
  );

  await page.context().clearCookies();
  await enter(page, '主要照顧者');
  await openElder(page, '王金水');
  await page.getByRole('button', { name: '編輯資料' }).click();
  await dialog(page).getByLabel('注意事項').fill('使用助行器，晚上起床要有人陪。');
  await submit(page);
  await saved(page);
  await page.getByRole('link', { name: '交接單' }).click();
  await expect(main).toContainText('最近 7 天');
  await expect(main).toContainText('使用助行器，晚上起床要有人陪。使用助行器。');
  await page.getByLabel('改從哪一天算起').fill(day());
  await expect(main).toContainText('使用助行器，晚上起床要有人陪。使用助行器，起身時需有人在旁。');
});

test('家屬與居服員的紀錄能互相接上', async ({ page }) => {
  await enter(page, '主要照顧者');
  await page.getByRole('button', { name: '寫日誌' }).click();
  await dialog(page).getByLabel('長輩').selectOption({ label: '陳秀月' });
  await dialog(page).getByLabel('類型').selectOption({ label: '身體狀況' });
  await dialog(page).getByLabel('內容').fill('昨晚起來三次，散步不要走太遠');
  await submit(page);
  await saved(page);
  await openElder(page, '陳秀月');
  await page.getByRole('link', { name: '回診摘要' }).click();
  const main = page.getByRole('main');
  await expect(main).toContainText('昨晚起來三次');
  // 居服員寫的交接也要給醫師看
  await expect(main).toContainText('下午有參加唱歌活動');
});

test('居服員到班重點有家屬寫的日誌，任務可以註明沒有做', async ({ page }) => {
  await enter(page, '居服員');
  const main = page.getByRole('main');
  await expect(main).toContainText('你上次來之後，其他人寫的日誌');
  await expect(main).toContainText('睡前說腰有點痠');
  await page.getByRole('button', { name: '其他結果：協助洗澡' }).click();
  await dialog(page).getByLabel('說明（選填）').fill('膝蓋痛，改成擦澡');
  await submit(page);
  await saved(page);
  await expect(main).toContainText('沒有做（膝蓋痛，改成擦澡）');
});
