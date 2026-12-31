import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { removeExpiredDemos } from '../src/services/demo.js';
import { todayInTaipei } from '../src/lib/time.js';

type Agent = ReturnType<typeof request.agent>;

const PASSWORD = 'test-password-1';
const today = todayInTaipei();
const now = () => new Date().toISOString();
const addDays = (date: string, n: number) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);

async function resetDatabase() {
  const [db] = await prisma.$queryRaw<{ name: string }[]>`SELECT DATABASE() AS name`;
  if (!db?.name.endsWith('_test')) throw new Error('只能清空測試資料庫');
  await prisma.elder.deleteMany();
  await prisma.familyInvitation.deleteMany();
  await prisma.family.deleteMany();
  await prisma.user.deleteMany();
  await prisma.resourceSource.deleteMany();
}

async function register(name: string): Promise<Agent> {
  const agent = request.agent(app);
  await agent
    .post('/api/auth/register')
    .send({ email: `${name}@example.test`, password: PASSWORD, displayName: name })
    .expect(201);
  return agent;
}

const memberId = async (agent: Agent) => (await agent.get('/api/auth/me')).body.memberships[0].memberId as string;

// 甲家庭：primary、member、caregiver（只能看 elderA）；乙家庭：outsider
let primary: Agent, member: Agent, caregiver: Agent, outsider: Agent;
let base: string, otherBase: string;
let elderA: string, elderB: string, otherElder: string;
let caregiverId: string, memberMemberId: string;

const elder = (name: string) => ({ name, birthDate: '1940-01-01' });
const log = (elderId: string, content = '測試') => ({ elderId, type: 'MEAL', content, occurredAt: now() });

beforeAll(async () => {
  await resetDatabase();
  [primary, member, caregiver, outsider] = (await Promise.all(
    ['primary', 'member', 'caregiver', 'outsider'].map(register),
  )) as [Agent, Agent, Agent, Agent];

  base = `/api/families/${(await primary.post('/api/families').send({ name: '甲' }).expect(201)).body.id}`;
  otherBase = `/api/families/${(await outsider.post('/api/families').send({ name: '乙' }).expect(201)).body.id}`;
  elderA = (await primary.post(`${base}/elders`).send(elder('A')).expect(201)).body.id;
  elderB = (await primary.post(`${base}/elders`).send(elder('B')).expect(201)).body.id;
  otherElder = (await outsider.post(`${otherBase}/elders`).send(elder('C')).expect(201)).body.id;

  const invite = async (agent: Agent, body: object) => {
    const { token } = (await primary.post(`${base}/invitations`).send(body).expect(201)).body;
    await agent.post('/api/invitations/accept').send({ token }).expect(200);
  };
  await invite(member, { role: 'MEMBER' });
  await invite(caregiver, { role: 'CAREGIVER', elderIds: [elderA] });
  caregiverId = await memberId(caregiver);
  memberMemberId = await memberId(member);
});

afterAll(() => prisma.$disconnect());

describe('登入', () => {
  it('未登入不能使用 API', async () => {
    await request(app).get(`${base}/elders`).expect(401);
  });

  it('密碼錯誤與帳號不存在回覆相同訊息', async () => {
    const wrong = await request(app).post('/api/auth/login').send({ email: 'primary@example.test', password: 'wrong' });
    const missing = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.test', password: 'wrong' });
    expect(wrong.status).toBe(401);
    expect(missing.status).toBe(401);
    expect(wrong.body).toEqual(missing.body);
  });

  it('Email 不分大小寫，且不能重複註冊', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'PRIMARY@example.test', password: PASSWORD, displayName: 'x' });
    expect(res.status).toBe(409);
  });

  it('cookie 為 HttpOnly，資料庫不存密碼與 token 原文', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'primary@example.test', password: PASSWORD });
    const cookie = res.headers['set-cookie']![0]!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    const token = /carelink_session=([^;]+)/.exec(cookie)![1]!;
    expect(await prisma.session.count({ where: { tokenHash: token } })).toBe(0);
    expect((await prisma.user.findFirstOrThrow()).passwordHash).not.toContain(PASSWORD);
  });

  it('登出後原本的 cookie 立即失效', async () => {
    const login = await request(app).post('/api/auth/login').send({ email: 'member@example.test', password: PASSWORD });
    const cookie = login.headers['set-cookie']![0]!.split(';')[0]!;
    await request(app).get('/api/auth/me').set('Cookie', cookie).expect(200);
    await request(app).post('/api/auth/logout').set('Cookie', cookie).expect(204);
    await request(app).get('/api/auth/me').set('Cookie', cookie).expect(401);
  });
});

describe('家庭之間的資料隔離', () => {
  it('不能讀取其他家庭', async () => {
    for (const path of [
      '/elders',
      `/elders/${elderA}`,
      '/care-logs',
      '/members',
      `/today?date=${today}`,
      '/supplies',
    ]) {
      await outsider.get(base + path).expect(404);
    }
  });

  it('不能透過自己的家庭網址讀寫別家的長輩', async () => {
    await outsider.get(`${otherBase}/elders/${elderA}`).expect(404);
    await outsider.post(`${otherBase}/care-logs`).send(log(elderA)).expect(404);
    await outsider.put(`${otherBase}/elders/${elderA}`).send(elder('改名')).expect(404);
    await primary.post(`${base}/care-logs`).send(log(otherElder)).expect(404);
  });

  it('不能修改或刪除別家的紀錄', async () => {
    const { id } = (await primary.post(`${base}/care-logs`).send(log(elderA)).expect(201)).body;
    await outsider.put(`${otherBase}/care-logs/${id}`).send(log(otherElder)).expect(404);
    await outsider.delete(`${otherBase}/care-logs/${id}`).expect(404);
    expect(await prisma.careLog.count({ where: { id } })).toBe(1);
  });

  it('不能把任務指派給別家的成員', async () => {
    const assigneeId = await memberId(outsider);
    await primary.post(`${base}/tasks`).send({ elderId: elderA, assigneeId, title: 'x', dueAt: now() }).expect(404);
  });

  it('資料庫本身也會拒絕跨家庭的紀錄', async () => {
    const familyId = base.split('/').pop()!;
    await expect(
      prisma.careLog.create({
        data: {
          familyId,
          elderId: otherElder,
          createdById: caregiverId,
          type: 'MEAL',
          content: 'x',
          occurredAt: new Date(),
        },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });
});

describe('角色權限', () => {
  it('居服員只看得到被授權的長輩', async () => {
    const { body } = await caregiver.get(`${base}/elders`).expect(200);
    expect(body.map((e: { id: string }) => e.id)).toEqual([elderA]);
    await caregiver.get(`${base}/elders/${elderB}`).expect(404);
    await caregiver.post(`${base}/care-logs`).send(log(elderB)).expect(404);
    await caregiver.post(`${base}/care-logs`).send(log(elderA)).expect(201);
  });

  it('居服員的日誌、今天、耗材都不會出現未授權的長輩', async () => {
    await primary.post(`${base}/care-logs`).send(log(elderB, '不應該看到')).expect(201);
    await primary.post(`${base}/tasks`).send({ elderId: elderB, title: '不應該看到', dueAt: now() }).expect(201);
    await primary
      .post(`${base}/supplies`)
      .send({ elderId: elderB, name: '不應該看到', unit: '片', quantity: 0, reorderThreshold: 1 })
      .expect(201);
    for (const path of ['/care-logs', `/care-logs?elderId=${elderB}`, `/today?date=${today}`]) {
      const res = await caregiver.get(base + path).expect(200);
      expect(JSON.stringify(res.body)).not.toContain('不應該看到');
    }
  });

  it('只有主要照顧者能管理長輩、藥物與成員', async () => {
    for (const agent of [member, caregiver]) {
      await agent.post(`${base}/elders`).send(elder('x')).expect(403);
      await agent.put(`${base}/elders/${elderA}`).send(elder('x')).expect(403);
      await agent.post(`${base}/medications`).send({}).expect(403);
      await agent.post(`${base}/invitations`).send({ role: 'MEMBER' }).expect(403);
      await agent.delete(`${base}/members/${caregiverId}`).expect(403);
    }
  });

  it('家庭成員只能改自己寫的日誌，主要照顧者可以改全部', async () => {
    const mine = (await member.post(`${base}/care-logs`).send(log(elderA)).expect(201)).body.id;
    const theirs = (await primary.post(`${base}/care-logs`).send(log(elderA)).expect(201)).body.id;
    await member.put(`${base}/care-logs/${mine}`).send(log(elderA, '已修改')).expect(200);
    await member.put(`${base}/care-logs/${theirs}`).send(log(elderA)).expect(403);
    await member.delete(`${base}/care-logs/${theirs}`).expect(403);
    await primary.delete(`${base}/care-logs/${mine}`).expect(204);
  });

  it('居服員只能完成指派給自己的任務，也不能新增任務', async () => {
    const add = async (assigneeId: string) =>
      (await primary.post(`${base}/tasks`).send({ elderId: elderA, assigneeId, title: 't', dueAt: now() }).expect(201))
        .body.id;
    await caregiver
      .put(`${base}/tasks/${await add(caregiverId)}/status`)
      .send({ done: true })
      .expect(204);
    await caregiver
      .put(`${base}/tasks/${await add(memberMemberId)}/status`)
      .send({ done: true })
      .expect(403);
    await caregiver.post(`${base}/tasks`).send({ elderId: elderA, title: 'x', dueAt: now() }).expect(403);
  });

  it('不能把任務指派給沒有權限的居服員', async () => {
    await primary
      .post(`${base}/tasks`)
      .send({ elderId: elderB, assigneeId: caregiverId, title: 'x', dueAt: now() })
      .expect(400);
  });
});

describe('居服員端', () => {
  const view = async (agent = caregiver) => (await agent.get(`${base}/today?date=${today}`).expect(200)).body;

  it('已移除的功能，直接呼叫 API 也不能使用', async () => {
    const day = `from=${today}&to=${today}`;
    for (const path of [
      `/calendar?${day}`,
      '/tasks',
      '/respites',
      '/supplies',
      '/members',
      `/elders/${elderA}/doses`,
    ]) {
      await caregiver.get(base + path).expect(403);
      await member.get(base + path).expect(200);
    }
    const appointment = { elderId: elderA, type: 'OTHER', title: 'x', startsAt: now() };
    await caregiver.post(`${base}/appointments`).send(appointment).expect(403);
    await caregiver.get('/api/resources').expect(403);
    await caregiver.get('/api/resources/areas').expect(403);
    await caregiver.put('/api/resources/x/favorite').expect(403);
    await caregiver.post('/api/assistant').send({ question: '誰可以申請？' }).expect(403);
  });

  it('同時是另一個家庭的家屬時，仍可使用長照資源與助理', async () => {
    const both = await register('both');
    await both.get('/api/resources').expect(200); // 還沒加入家庭
    const { token } = (
      await primary
        .post(`${base}/invitations`)
        .send({ role: 'CAREGIVER', elderIds: [elderA] })
        .expect(201)
    ).body;
    await both.post('/api/invitations/accept').send({ token }).expect(200);
    await both.get('/api/resources').expect(403);
    await both.post('/api/families').send({ name: '自己家' }).expect(201);
    await both.get('/api/resources').expect(200);
  });

  it('長輩資料只有照顧必要的內容，健康數值每項只給最近一次', async () => {
    const full = {
      ...elder('A'),
      city: '臺北市',
      chronicConditions: '不該看到的病史',
      allergies: '海鮮',
      notes: '靠左側說話',
    };
    await primary.put(`${base}/elders/${elderA}`).send(full).expect(200);
    await primary
      .post(`${base}/appointments`)
      .send({ elderId: elderA, type: 'CLINIC_VISIT', title: '回診', startsAt: now(), questionsToAsk: '不該看到的問題' })
      .expect(201);
    for (const [value, minutes] of [
      [50, 2],
      [51, 1],
    ] as const) {
      const measuredAt = new Date(Date.now() - minutes * 60_000).toISOString();
      await primary
        .post(`${base}/health-records`)
        .send({ elderId: elderA, type: 'WEIGHT', value, measuredAt })
        .expect(201);
    }
    const detail = (await caregiver.get(`${base}/elders/${elderA}`).expect(200)).body;
    expect(detail).toMatchObject({ allergies: '海鮮', notes: '靠左側說話' });
    expect(
      detail.health.filter((r: { type: string }) => r.type === 'WEIGHT').map((r: { value: number }) => r.value),
    ).toEqual([51]);
    for (const key of ['chronicConditions', 'birthDate', 'city', 'visits', 'alertRules'])
      expect(detail).not.toHaveProperty(key);
    const all = JSON.stringify([detail, (await caregiver.get(`${base}/elders`)).body, await view()]);
    expect(all).not.toContain('不該看到');
    expect((await view()).appointments.length).toBeGreaterThan(0);
  });

  it('今天只列自己的任務，到班重點帶出最近一則交接', async () => {
    const add = (title: string, assigneeId: string | null) =>
      primary.post(`${base}/tasks`).send({ elderId: elderA, assigneeId, title, dueAt: now() }).expect(201);
    await Promise.all([add('我的任務', caregiverId), add('家屬的任務', memberMemberId), add('沒有人負責', null)]);
    const { tasks, briefs } = await view();
    const titles = tasks.map((t: { title: string }) => t.title);
    expect(titles).toContain('我的任務');
    expect(tasks.every((t: { assigneeId: string }) => t.assigneeId === caregiverId)).toBe(true);
    expect(briefs).toHaveLength(1);
    await member
      .post(`${base}/care-logs`)
      .send({ ...log(elderA, '上一班的交接'), type: 'HANDOVER' })
      .expect(201);
    expect((await view()).briefs[0]).toMatchObject({ id: elderA, handover: { content: '上一班的交接' } });
    expect((await view(member)).briefs).toBeNull();
  });

  it('到班重點列出家屬寫的各類日誌，不含自己寫的與看不到的長輩', async () => {
    const add = async (agent: Agent, elderId: string, content: string) =>
      agent
        .post(`${base}/care-logs`)
        .send({ ...log(elderId, content), type: 'CONDITION' })
        .expect(201);
    await add(member, elderA, '昨晚起來三次');
    await add(caregiver, elderA, '居服員自己寫的');
    await add(member, elderB, '另一位長輩的事');
    const contents = JSON.stringify((await view()).briefs.map((b: { logs: object }) => b.logs));
    expect(contents).toContain('昨晚起來三次');
    expect(contents).not.toContain('居服員自己寫的');
    expect(contents).not.toContain('另一位長輩的事');
  });

  it('任務可以標示沒有做並說明，之後不再列為未完成', async () => {
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();
    const task = { elderId: elderA, assigneeId: caregiverId, title: '協助洗澡', dueAt: yesterday };
    const { id } = (await primary.post(`${base}/tasks`).send(task).expect(201)).body;
    const isOverdue = async () => (await view()).overdueTasks.some((t: { id: string }) => t.id === id);
    const set = (body: object) => caregiver.put(`${base}/tasks/${id}/status`).send(body);
    const find = () => prisma.careTask.findUniqueOrThrow({ where: { id } });
    expect(await isOverdue()).toBe(true);
    await set({ done: true, skipped: true }).expect(400);
    await set({ done: false, skipped: true, note: '膝蓋痛，改成擦澡' }).expect(204);
    expect(await isOverdue()).toBe(false);
    expect(await find()).toMatchObject({ status: 'SKIPPED', note: '膝蓋痛，改成擦澡', completedAt: null });
    await set({ done: false }).expect(204);
    expect(await find()).toMatchObject({ status: 'PENDING', note: null });
    await primary.delete(`${base}/tasks/${id}`).expect(204);
  });

  it('日誌可以一次查詢多種類型', async () => {
    const url = `${base}/care-logs?elderId=${elderA}&size=100&type=`;
    const { items } = (await primary.get(`${url}CONDITION,HANDOVER`).expect(200)).body;
    expect(new Set(items.map((l: { type: string }) => l.type))).toEqual(new Set(['CONDITION', 'HANDOVER']));
    await primary.get(`${url}CONDITION,WRONG`).expect(400);
  });

  it('回報的異常會出現在家屬的今天，家屬確認後才移除', async () => {
    const incident = { ...log(elderA, '走路不穩'), type: 'INCIDENT' };
    await member.post(`${base}/care-logs`).send(incident).expect(403);
    const { id } = (await caregiver.post(`${base}/care-logs`).send(incident).expect(201)).body;
    const has = async (agent: Agent) => (await view(agent)).incidents.some((r: { id: string }) => r.id === id);
    expect(await has(primary)).toBe(true);
    await caregiver
      .put(`${base}/care-logs/${id}`)
      .send({ ...incident, type: 'OTHER' })
      .expect(400);
    await caregiver.post(`${base}/care-logs/${id}/handled`).expect(403);
    await outsider.post(`${otherBase}/care-logs/${id}/handled`).expect(404);
    await member.post(`${base}/care-logs/${id}/handled`).send({ note: '已帶去看診' }).expect(204);
    await member.post(`${base}/care-logs/${id}/handled`).expect(404);
    expect(await has(primary)).toBe(false);
    await caregiver.delete(`${base}/care-logs/${id}`).expect(400);
    expect(await prisma.careLog.findUniqueOrThrow({ where: { id } })).toMatchObject({
      handledById: memberMemberId,
      handledNote: '已帶去看診',
    });
    // 居服員在到班重點看得到家屬怎麼處理
    const { items } = (await view()).briefs[0].logs;
    expect(items.find((l: { id: string }) => l.id === id)).toMatchObject({ handledNote: '已帶去看診' });
  });

  it('耗材只能登記用掉與回報快沒了，補貨後回報會清除', async () => {
    const { id } = (
      await primary
        .post(`${base}/supplies`)
        .send({ elderId: elderA, name: '手套', unit: '雙', quantity: 20, reorderThreshold: 1 })
        .expect(201)
    ).body;
    const listed = async (agent: Agent) => (await view(agent)).supplies.some((s: { id: string }) => s.id === id);
    expect([await listed(caregiver), await listed(primary)]).toEqual([true, false]);
    await caregiver.post(`${base}/supplies/${id}/adjust`).send({ delta: -1 }).expect(204);
    await caregiver.post(`${base}/supplies/${id}/adjust`).send({ delta: 5 }).expect(403);
    await caregiver.post(`${base}/supplies/${id}/report-low`).expect(204);
    expect(await listed(primary)).toBe(true);
    await member.post(`${base}/supplies/${id}/adjust`).send({ delta: 5 }).expect(204);
    expect(await listed(primary)).toBe(false);
  });

  it('不能登記「暫停」，登記結果帶出登記者的角色', async () => {
    const { id } = (
      await primary
        .post(`${base}/medications`)
        .send({ elderId: elderA, name: '藥', dosage: '1 顆', startDate: today, times: ['00:00'], firstTime: '00:00' })
        .expect(201)
    ).body;
    const dose = { date: today, time: '00:00' };
    await caregiver
      .post(`${base}/medications/${id}/doses`)
      .send({ ...dose, result: 'HELD' })
      .expect(403);
    await caregiver.post(`${base}/medications/${id}/doses`).send(dose).expect(201);
    await caregiver
      .put(`${base}/medications/${id}/doses`)
      .send({ ...dose, result: 'HELD' })
      .expect(403);
    const found = (await view(primary)).doses.find((d: { medicationId: string }) => d.medicationId === id);
    expect(found).toMatchObject({ status: 'TAKEN', record: { by: { role: 'CAREGIVER' } } });
  });
});

describe('邀請與成員管理', () => {
  it('邀請連結只能使用一次，同時送出也只有一人成功', async () => {
    const { token } = (await primary.post(`${base}/invitations`).send({ role: 'MEMBER' }).expect(201)).body;
    const [a, b] = await Promise.all([register('invitee1'), register('invitee2')]);
    const results = await Promise.all([a, b].map((x) => x.post('/api/invitations/accept').send({ token })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  });

  it('過期的邀請無法使用', async () => {
    const { token } = (await primary.post(`${base}/invitations`).send({ role: 'MEMBER' }).expect(201)).body;
    await prisma.familyInvitation.updateMany({ where: { acceptedAt: null }, data: { expiresAt: new Date(0) } });
    await outsider.post('/api/invitations/accept').send({ token }).expect(400);
  });

  it('不能邀請成主要照顧者，居服員必須指定本家庭的長輩', async () => {
    await primary.post(`${base}/invitations`).send({ role: 'PRIMARY' }).expect(400);
    await primary.post(`${base}/invitations`).send({ role: 'CAREGIVER' }).expect(400);
    await primary
      .post(`${base}/invitations`)
      .send({ role: 'CAREGIVER', elderIds: [otherElder] })
      .expect(404);
  });

  it('可以修改成員角色與可查看的長輩，失去權限的任務會改為未指派', async () => {
    const user = await register('changing');
    const { token } = (await primary.post(`${base}/invitations`).send({ role: 'MEMBER' }).expect(201)).body;
    await user.post('/api/invitations/accept').send({ token }).expect(200);
    const id = await memberId(user);
    const task = (
      await primary
        .post(`${base}/tasks`)
        .send({ elderId: elderB, assigneeId: id, title: 't', dueAt: now() })
        .expect(201)
    ).body.id;

    await primary
      .patch(`${base}/members/${id}`)
      .send({ role: 'CAREGIVER', relationship: '看護', elderIds: [elderA] })
      .expect(204);
    expect((await user.get(`${base}/elders`)).body).toHaveLength(1);
    expect((await prisma.careTask.findUniqueOrThrow({ where: { id: task } })).assigneeId).toBeNull();

    await primary.patch(`${base}/members/${id}`).send({ role: 'MEMBER' }).expect(204);
    expect((await user.get(`${base}/elders`)).body).toHaveLength(2);
  });

  it('移除成員後立即失去權限，但日誌仍保留', async () => {
    const user = await register('leaving');
    const invite = async () =>
      user
        .post('/api/invitations/accept')
        .send({ token: (await primary.post(`${base}/invitations`).send({ role: 'MEMBER' }).expect(201)).body.token })
        .expect(200);
    await invite();
    const logId = (await user.post(`${base}/care-logs`).send(log(elderA)).expect(201)).body.id;
    await primary.delete(`${base}/members/${await memberId(user)}`).expect(204);
    await user.get(`${base}/elders`).expect(404);
    expect(await prisma.careLog.count({ where: { id: logId } })).toBe(1);
    await invite(); // 可以重新加入
    await user.get(`${base}/elders`).expect(200);
  });

  it('不能移除主要照顧者', async () => {
    await primary.delete(`${base}/members/${await memberId(primary)}`).expect(400);
  });
});

describe('用藥', () => {
  const medication = (body: object = {}) => ({
    elderId: elderA,
    name: '測試藥品',
    dosage: '1 顆',
    startDate: '2026-01-01',
    times: ['00:00'],
    firstTime: '00:00',
    ...body,
  });
  const addMedication = async (body: object = {}) =>
    (await primary.post(`${base}/medications`).send(medication(body)).expect(201)).body.id as string;
  const dose = { date: today, time: '00:00' };
  const url = (id: string) => `${base}/medications/${id}/doses`;
  const onToday = async (id: string) =>
    (await primary.get(`${base}/today?date=${today}`)).body.doses.filter(
      (d: { medicationId: string }) => d.medicationId === id,
    );
  const inHistory = async (id: string) =>
    (await primary.get(`${base}/elders/${elderA}/doses?days=7`)).body.items.filter(
      (d: { medicationId: string }) => d.medicationId === id,
    );

  it('兩人同時登記同一劑，只有一人成功', async () => {
    const id = await addMedication();
    const results = await Promise.all([primary, member, caregiver].map((a) => a.post(url(id)).send(dose)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
  });

  it('只能登記有安排的時間，不能登記未來', async () => {
    const id = await addMedication();
    await primary.post(url(id)).send({ date: today, time: '09:00' }).expect(400);
    await primary.post(url(id)).send({ date: '2099-01-01', time: '00:00' }).expect(400);
    await primary
      .post(url(id))
      .send({ date: addDays(today, -1), time: '00:00' })
      .expect(400); // 加入系統之前
  });

  it('只有登記者或主要照顧者能取消或更正登記', async () => {
    const id = await addMedication();
    await member.post(url(id)).send(dose).expect(201);
    await caregiver
      .post(`${url(id)}/undo`)
      .send(dose)
      .expect(404);
    await caregiver
      .put(url(id))
      .send({ ...dose, result: 'REFUSED' })
      .expect(404);
    await member
      .put(url(id))
      .send({ ...dose, result: 'REFUSED' })
      .expect(204);
    await primary
      .post(`${url(id)}/undo`)
      .send(dose)
      .expect(204);
  });

  it('可以記錄拒服、暫停、未服與原因，並分開保存排定、實際與登記時間', async () => {
    const id = await addMedication();
    const takenAt = `${today}T00:00:30+08:00`;
    await primary
      .post(url(id))
      .send({ ...dose, takenAt })
      .expect(201);
    let [d] = await onToday(id);
    expect(d).toMatchObject({
      status: 'TAKEN',
      record: { by: { name: 'primary' }, takenAt: new Date(takenAt).toISOString() },
    });
    expect(d.scheduledFor).toBe(new Date(`${today}T00:00:00+08:00`).toISOString());
    expect(Date.parse(d.record.recordedAt)).toBeGreaterThan(Date.now() - 60_000);
    for (const result of ['REFUSED', 'HELD', 'NOT_TAKEN']) {
      await primary
        .put(url(id))
        .send({ ...dose, result, reason: '原因' })
        .expect(204);
      [d] = await onToday(id);
      expect(d).toMatchObject({ status: result, record: { reason: '原因', takenAt: null } });
    }
    await primary
      .put(url(id))
      .send({ ...dose, result: 'OTHER' })
      .expect(400);
    await primary
      .put(url(id))
      .send({ ...dose, takenAt: '2099-01-01T00:00:00Z' })
      .expect(400);
  });

  it('提早超過 60 分鐘登記要再確認，依醫囑暫停除外', async () => {
    const id = await addMedication({ times: ['00:00'], firstTime: '00:00' });
    // 實際時間早於排定時間 2 小時，不受測試執行時刻影響
    const early = { ...dose, takenAt: new Date(Date.parse(`${today}T00:00:00+08:00`) - 2 * 3_600_000).toISOString() };
    expect((await primary.post(url(id)).send(early).expect(409)).body.error.code).toBe('CONFIRM_EARLY');
    await primary
      .post(url(id))
      .send({ ...early, confirmEarly: true })
      .expect(201);
  });

  it('停藥後今天不再出現，但當天已登記的仍可更正', async () => {
    const id = await addMedication({ times: ['00:00', '23:59'] });
    expect(await onToday(id)).toHaveLength(2);
    await primary.post(url(id)).send(dose).expect(201);
    await primary.post(`${base}/medications/${id}/stop`).expect(204);
    expect(await onToday(id)).toMatchObject([{ time: '00:00', isStopped: true }]);
    await primary
      .put(url(id))
      .send({ ...dose, result: 'NOT_TAKEN' })
      .expect(204);
    expect(await inHistory(id)).toMatchObject([{ status: 'NOT_TAKEN' }]);
    await primary
      .post(`${url(id)}/undo`)
      .send(dose)
      .expect(204);
    expect(await onToday(id)).toHaveLength(0);
    await primary.post(url(id)).send(dose).expect(400); // 停用後不能再新增登記
  });

  it('過敏欄位和藥名相符時要再確認才會新增', async () => {
    const elderId = (
      await primary
        .post(`${base}/elders`)
        .send({ ...elder('過敏'), allergies: '盤尼西林、海鮮' })
        .expect(201)
    ).body.id;
    const send = (name: string, confirmAllergy?: boolean) =>
      primary.post(`${base}/medications`).send(medication({ elderId, name, confirmAllergy }));
    const res = await send('盤尼西林 V 鉀');
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'CONFIRM_ALLERGY', message: expect.stringContaining('盤尼西林') });
    expect(await prisma.medication.count({ where: { elderId } })).toBe(0);
    await send('盤尼西林 V 鉀', true).expect(201);
    await send('示範藥品').expect(201);
  });
});

describe('需立即處理的數值', () => {
  const rule = (body: object) => ({ orderedBy: '示範診所', ...body });
  const measure = async (value: number, secondaryValue: number) =>
    (
      await caregiver
        .post(`${base}/health-records`)
        .send({ elderId: elderA, type: 'BLOOD_PRESSURE', value, secondaryValue, measuredAt: now() })
        .expect(201)
    ).body;
  const alerts = async () => (await primary.get(`${base}/today?date=${today}`)).body.alerts;
  const url = () => `${base}/elders/${elderA}/alert-rules/BLOOD_PRESSURE`;

  it('沒有設定標準時不分級，設定後達到標準才出現在今天，按已處理後移除', async () => {
    expect((await measure(230, 130)).isUrgent).toBe(false);
    expect(await alerts()).toEqual([]);
    await primary
      .put(url())
      .send(rule({ high: 200, secondaryHigh: 125 }))
      .expect(204);
    expect((await measure(199, 124)).isUrgent).toBe(false);
    const byLower = await measure(150, 125);
    const { id } = await measure(200, 100);
    expect(byLower.isUrgent).toBe(true);
    expect((await alerts()).map((r: { id: string }) => r.id).sort()).toEqual([id, byLower.id].sort());
    expect((await caregiver.get(`${base}/today?date=${today}`)).body.alerts).toHaveLength(2);
    await caregiver.post(`${base}/health-records/${id}/handled`).expect(403);
    await outsider.post(`${otherBase}/health-records/${id}/handled`).expect(404);
    await member.post(`${base}/health-records/${id}/handled`).expect(204);
    await primary.post(`${base}/health-records/${byLower.id}/handled`).expect(204);
    expect(await alerts()).toEqual([]);
  });

  it('標準只有主要照顧者能設定，並檢查內容', async () => {
    await member
      .put(url())
      .send(rule({ high: 200 }))
      .expect(403);
    await caregiver.delete(url()).expect(403);
    await outsider
      .put(`${otherBase}/elders/${elderA}/alert-rules/BLOOD_PRESSURE`)
      .send(rule({ high: 200 }))
      .expect(404);
    await primary.put(url()).send(rule({})).expect(400);
    await primary.put(url()).send({ high: 200 }).expect(400);
    await primary
      .put(url())
      .send(rule({ high: 90, low: 100 }))
      .expect(400);
    await primary
      .put(url().replace('BLOOD_PRESSURE', 'HEART_RATE'))
      .send(rule({ high: 120, secondaryHigh: 90 }))
      .expect(400);
    await primary.delete(url()).expect(204);
    expect((await primary.get(`${base}/elders/${elderA}`)).body.alertRules).toEqual([]);
  });
});

describe('資料驗證', () => {
  it('血壓需要合理的收縮壓與舒張壓', async () => {
    const send = (body: object) =>
      primary.post(`${base}/health-records`).send({ elderId: elderA, measuredAt: now(), ...body });
    expect((await send({ type: 'BLOOD_PRESSURE', value: 120, secondaryValue: 80 })).status).toBe(201);
    expect((await send({ type: 'BLOOD_PRESSURE', value: 120 })).body.error.fields.secondaryValue).toBeTruthy();
    expect((await send({ type: 'BLOOD_PRESSURE', value: 80, secondaryValue: 120 })).status).toBe(400);
    expect((await send({ type: 'WEIGHT', value: 5000 })).status).toBe(400);
  });

  it('數值超出參考範圍時標示偏高或偏低，邊界值不標示', async () => {
    const send = (type: string, value: number, secondaryValue?: number) =>
      primary.post(`${base}/health-records`).send({ elderId: elderA, type, value, secondaryValue, measuredAt: now() });
    const check = async (...args: Parameters<typeof send>) => {
      const { body } = await send(...args).expect(201);
      return [body.valueStatus, body.secondaryStatus];
    };
    expect(await check('BLOOD_PRESSURE', 140, 90)).toEqual([null, null]);
    expect(await check('BLOOD_PRESSURE', 150, 55)).toEqual(['HIGH', 'LOW']);
    expect(await check('BLOOD_OXYGEN', 94)).toEqual([null, null]);
    expect(await check('BLOOD_OXYGEN', 93)).toEqual(['LOW', null]);
    expect(await check('BLOOD_SUGAR', 181)).toEqual(['HIGH', null]);
    expect(await check('TEMPERATURE', 38)).toEqual(['HIGH', null]);
    expect(await check('WEIGHT', 45)).toEqual([null, null]);
    await send('BLOOD_OXYGEN', 101).expect(400);
  });

  it('耗材同時扣除也不會變成負數', async () => {
    const { id } = (
      await primary
        .post(`${base}/supplies`)
        .send({ elderId: elderA, name: '看護墊', unit: '片', quantity: 3, reorderThreshold: 1 })
        .expect(201)
    ).body;
    const results = await Promise.all(
      Array.from({ length: 6 }, () => member.post(`${base}/supplies/${id}/adjust`).send({ delta: -1 })),
    );
    expect(results.filter((r) => r.status === 204)).toHaveLength(3);
    expect((await prisma.careSupply.findUniqueOrThrow({ where: { id } })).quantity).toBe(0);
  });

  it('日期篩選以台北時間計算', async () => {
    const content = '台北時間 1 月 2 日凌晨';
    await primary
      .post(`${base}/care-logs`)
      .send({ elderId: elderA, type: 'OTHER', content, occurredAt: '2026-01-02T00:30:00+08:00' })
      .expect(201);
    const on = async (d: string) => (await primary.get(`${base}/care-logs?from=${d}&to=${d}`)).body.total;
    expect(await on('2026-01-02')).toBe(1);
    expect(await on('2026-01-01')).toBe(0);
  });

  it('空白內容、未來時間與錯誤格式會被拒絕', async () => {
    const send = (body: object) => primary.post(`${base}/care-logs`).send({ ...log(elderA), ...body });
    expect((await send({ content: '   ' })).body.error.fields.content).toBe('這是必填欄位');
    expect((await send({ occurredAt: '2099-01-01T00:00:00Z' })).status).toBe(400);
    expect((await send({ elderId: "' OR 1=1" })).status).toBe(400);
    await primary.get(`${base}/calendar?from=2026-02-30&to=2026-03-01`).expect(400);
  });
});

describe('回診摘要', () => {
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const visit = (elderId: string, startsAt: string, questionsToAsk: string) =>
    primary
      .post(`${base}/appointments`)
      .send({ elderId, type: 'CLINIC_VISIT', title: '回診', startsAt, questionsToAsk })
      .expect(201);
  const questions = async (elderId: string) =>
    (await primary.get(`${base}/elders/${elderId}`)).body.visits.map(
      (v: { questionsToAsk: string }) => v.questionsToAsk,
    );

  it('預約時間過了，當天仍看得到想問的問題', async () => {
    const id = (await primary.post(`${base}/elders`).send(elder('回診')).expect(201)).body.id;
    await visit(id, `${addDays(today, -1)}T23:59:00+08:00`, '昨天的問題');
    await visit(id, `${addDays(today, 3)}T09:00:00+08:00`, '下次的問題');
    expect(await questions(id)).toEqual(['下次的問題']);
    await visit(id, `${today}T00:00:00+08:00`, '今天的問題');
    expect(await questions(id)).toEqual(['今天的問題']);
  });

  it('服藥紀錄列出已登記與沒有登記的時間，不列加入系統之前的', async () => {
    const id = (await primary.post(`${base}/elders`).send(elder('服藥')).expect(201)).body.id;
    const med = (
      await primary
        .post(`${base}/medications`)
        .send({ elderId: id, name: '藥', dosage: '1 顆', startDate: addDays(today, -3), times: ['00:00', '12:00'] })
        .expect(201)
    ).body.id;
    const get = async () => (await primary.get(`${base}/elders/${id}/doses?days=3`).expect(200)).body.items;
    expect(await get()).toEqual([]);

    await prisma.medication.update({
      where: { id: med },
      data: { firstDoseAt: new Date(`${addDays(today, -2)}T12:00:00+08:00`) },
    });
    const day = addDays(today, -1);
    await member
      .post(`${base}/medications/${med}/doses`)
      .send({ date: day, time: '00:00', takenAt: `${day}T00:10:00+08:00` })
      .expect(201);
    const items: { date: string; time: string; status: string; record: { by: { name: string } } | null }[] =
      await get();
    expect(items.filter((d) => d.date !== today).map((d) => [d.date, d.time, d.status, d.record?.by.name])).toEqual([
      [day, '12:00', 'MISSED', undefined],
      [day, '00:00', 'TAKEN', 'member'],
      [addDays(today, -2), '12:00', 'MISSED', undefined],
    ]);
  });

  it('服藥紀錄同樣受權限限制', async () => {
    await caregiver.get(`${base}/elders/${elderB}/doses`).expect(403);
    await outsider.get(`${base}/elders/${elderA}/doses`).expect(404);
    await outsider.get(`${otherBase}/elders/${elderA}/doses`).expect(404);
  });

  it('健康數值不能填未來的時間', async () => {
    const send = (measuredAt: string) =>
      primary.post(`${base}/health-records`).send({ elderId: elderA, type: 'WEIGHT', value: 50, measuredAt });
    expect((await send(ago(-60)).expect(400)).body.error.fields.measuredAt).toBe('不能填寫未來的時間');
    await send(ago(5)).expect(201);
  });
});

describe('安排喘息', () => {
  const respite = (body: object = {}) => ({
    elderId: elderA,
    type: 'RESPITE',
    title: '喘息',
    startsAt: `${addDays(today, 40)}T10:00:00+08:00`,
    endsAt: `${addDays(today, 42)}T16:00:00+08:00`,
    ...body,
  });
  const post = (body: object, agent = primary) => agent.post(`${base}/appointments`).send(body);

  it('跨日的喘息每天都出現在行事曆，結束後不再出現', async () => {
    const { id } = (await post(respite()).expect(201)).body;
    const on = async (n: number) => {
      const d = addDays(today, n);
      const { body } = await member.get(`${base}/calendar?from=${d}&to=${d}`).expect(200);
      return body.appointments.some((a: { id: string }) => a.id === id);
    };
    expect(await Promise.all([39, 40, 41, 42, 43].map(on))).toEqual([false, true, true, true, false]);
    const list = (await member.get(`${base}/respites`).expect(200)).body;
    expect(list.map((a: { id: string }) => a.id)).toEqual([id]);
    await primary.delete(`${base}/appointments/${id}`).expect(204);
  });

  it('必須有合理的結束時間，改成其他類型時清除', async () => {
    for (const endsAt of [null, `${addDays(today, 40)}T09:00:00+08:00`, `${addDays(today, 90)}T09:00:00+08:00`]) {
      expect((await post(respite({ endsAt })).expect(400)).body.error.fields.endsAt).toBeTruthy();
    }
    const { id } = (await post(respite()).expect(201)).body;
    const changed = await primary
      .put(`${base}/appointments/${id}`)
      .send(respite({ type: 'OTHER' }))
      .expect(200);
    expect(changed.body.endsAt).toBeNull();
    await primary.delete(`${base}/appointments/${id}`).expect(204);
  });

  it('居服員不能安排，也看不到喘息清單', async () => {
    await post(respite(), caregiver).expect(403);
    await caregiver.get(`${base}/respites`).expect(403);
    await outsider.get(`${base}/respites`).expect(404);
  });

  it('可以記錄長輩所在縣市，不接受清單以外的值', async () => {
    const put = (city: string) => primary.put(`${base}/elders/${elderB}`).send({ ...elder('B'), city });
    expect((await put('臺北市').expect(200)).body.city).toBe('臺北市');
    await put('火星市').expect(400);
    expect((await put('').expect(200)).body.city).toBeNull();
  });
});

describe('喘息重疊', () => {
  const at = (n: number, time: string) => `${addDays(today, n)}T${time}:00+08:00`;
  let elderId: string;
  const post = (path: string, body: object) => primary.post(base + path).send({ elderId, title: '項目', ...body });
  const respite = (body: object = {}) => ({
    type: 'RESPITE',
    title: '喘息',
    startsAt: at(10, '09:00'),
    endsAt: at(12, '17:00'),
    ...body,
  });

  beforeAll(async () => {
    elderId = (await primary.post(`${base}/elders`).send(elder('重疊')).expect(201)).body.id;
    await post('/tasks', { title: '期間的任務', dueAt: at(11, '10:00') }).expect(201);
    await post('/tasks', { title: '結束後的任務', dueAt: at(12, '17:00') }).expect(201);
    await post('/appointments', { type: 'CLINIC_VISIT', title: '期間的回診', startsAt: at(10, '09:30') }).expect(201);
    await primary
      .post(`${base}/tasks`)
      .send({ elderId: elderA, title: '別人的任務', dueAt: at(11, '10:00') })
      .expect(201);
  });

  it('儲存前列出期間內的任務、行程與其他喘息，確認後才儲存', async () => {
    const { error } = (await post('/appointments', respite()).expect(409)).body;
    expect(error.code).toBe('CONFIRM_OVERLAP');
    expect(error.message).toMatch(/2 項安排[\s\S]*期間的回診[\s\S]*期間的任務/);
    expect(error.message).not.toMatch(/結束後的任務|別人的任務/);
    const { id } = (await post('/appointments', respite({ confirmOverlap: true })).expect(201)).body;
    expect(
      (await post('/appointments', respite({ startsAt: at(12, '08:00'), endsAt: at(12, '09:00') })).expect(409)).body
        .error.message,
    ).toContain('（喘息）');

    // 只改名稱不再提醒，改時間才會
    const url = `${base}/appointments/${id}`;
    await primary
      .put(url)
      .send({ elderId, ...respite({ title: '改名' }) })
      .expect(200);
    await primary
      .put(url)
      .send({ elderId, ...respite({ endsAt: at(12, '18:00') }) })
      .expect(409);
    expect((await primary.get(url).expect(200)).body).toMatchObject({ id, title: '改名' });
    await caregiver.get(url).expect(403);
    await outsider.get(`${otherBase}/appointments/${id}`).expect(404);
  });

  it('把任務或行程排進喘息期間也會提醒', async () => {
    const task = { title: '新任務', dueAt: at(11, '12:00') };
    expect((await post('/tasks', task).expect(409)).body.error.message).toContain('喘息期間');
    await post('/tasks', { ...task, confirmOverlap: true }).expect(201);
    await post('/appointments', { type: 'OTHER', startsAt: at(11, '12:00') }).expect(409);
    await post('/tasks', { dueAt: at(12, '17:00') }).expect(201);
  });

  it('喘息期間的用藥標示出來，不算沒有登記', async () => {
    const { id } = (
      await post('/medications', {
        name: '藥',
        dosage: '1 顆',
        startDate: today,
        times: ['00:00'],
        firstTime: '00:00',
      }).expect(201)
    ).body;
    await post('/appointments', respite({ startsAt: at(0, '00:00'), endsAt: at(1, '00:00') })).expect(201);
    const doses = (await primary.get(`${base}/today?date=${today}`)).body.doses;
    expect(doses.find((d: { medicationId: string }) => d.medicationId === id)).toMatchObject({
      status: 'RESPITE',
      inRespite: true,
    });
    const items = async () => (await primary.get(`${base}/elders/${elderId}/doses`)).body.items;
    expect(await items()).toMatchObject([{ status: 'RESPITE' }]);
    await primary.post(`${base}/medications/${id}/doses`).send({ date: today, time: '00:00' }).expect(201);
    expect(await items()).toMatchObject([{ status: 'TAKEN', inRespite: true }]);
  });
});

describe('採買與耗材', () => {
  const supply = { name: '尿布', unit: '片', quantity: 6, reorderThreshold: 10 };
  const add = async (elderId = elderA) =>
    (
      await primary
        .post(`${base}/supplies`)
        .send({ ...supply, elderId })
        .expect(201)
    ).body.id as string;
  const stock = async (id: string) => (await prisma.careSupply.findUniqueOrThrow({ where: { id } })).quantity;

  it('完成連結的任務時更新存量，同時完成只算一次，改回未完成會扣回', async () => {
    const supplyId = await add();
    const task = { elderId: elderA, title: '採買', dueAt: now(), supplyId };
    const { id } = (await primary.post(`${base}/tasks`).send(task).expect(201)).body;
    const set = (body: object, agent = primary) => agent.put(`${base}/tasks/${id}/status`).send(body);
    await set({ done: true, purchased: 0 }).expect(400);
    const results = await Promise.all([set({ done: true, purchased: 20 }), set({ done: true, purchased: 20 }, member)]);
    expect(results.map((r) => r.status).sort()).toEqual([204, 409]);
    expect(await stock(supplyId)).toBe(26);
    await set({ done: false }).expect(204);
    await set({ done: false }).expect(204);
    expect(await stock(supplyId)).toBe(6);
    await set({ done: true }).expect(204); // 不更新存量
    expect(await stock(supplyId)).toBe(6);
  });

  it('只能連結同一位長輩的耗材，沒有連結時不能填數量', async () => {
    const task = { elderId: elderA, title: '採買', dueAt: now() };
    await primary
      .post(`${base}/tasks`)
      .send({ ...task, supplyId: await add(elderB) })
      .expect(400);
    const { id } = (await primary.post(`${base}/tasks`).send(task).expect(201)).body;
    await primary.put(`${base}/tasks/${id}/status`).send({ done: true, purchased: 3 }).expect(400);
  });

  it('用舊表單修改規格，不會蓋掉別人補的貨', async () => {
    const id = await add();
    await member.post(`${base}/supplies/${id}/adjust`).send({ delta: 20 }).expect(204);
    const put = (body: object) =>
      primary.put(`${base}/supplies/${id}`).send({ ...supply, elderId: elderA, quantity: undefined, ...body });
    await put({ specification: 'L' }).expect(204);
    expect(await stock(id)).toBe(26);
    expect((await put({ quantity: 8, previousQuantity: 6 }).expect(409)).body.error.message).toContain('26');
    await put({ quantity: 8, previousQuantity: 26 }).expect(204);
    expect(await stock(id)).toBe(8);
  });
});

describe('更正', () => {
  it('修改藥品不影響過去的紀錄，並留下修改紀錄', async () => {
    const elderId = (
      await primary
        .post(`${base}/elders`)
        .send({ ...elder('更正'), allergies: '盤尼西林' })
        .expect(201)
    ).body.id;
    const fields = { name: '藥', dosage: '1 顆', times: ['00:00'] };
    const { id } = (
      await primary
        .post(`${base}/medications`)
        .send({ ...fields, elderId, startDate: today, firstTime: '00:00' })
        .expect(201)
    ).body;
    await prisma.medication.update({
      where: { id },
      data: { firstDoseAt: new Date(`${addDays(today, -1)}T00:00:00+08:00`) },
    });
    const url = `${base}/medications/${id}`;
    const doses = async () =>
      (await primary.get(`${base}/elders/${elderId}/doses`)).body.items.map((d: { date: string; dosage: string }) => [
        d.date,
        d.dosage,
      ]);
    const detail = async () => (await primary.get(`${base}/elders/${elderId}`)).body.medications[0];
    const past = await doses();

    await member
      .put(url)
      .send({ ...fields, dosage: '2 顆' })
      .expect(403);
    await outsider.put(`${otherBase}/medications/${id}`).send(fields).expect(404);
    await primary
      .put(url)
      .send({ ...fields, name: '盤尼西林' })
      .expect(409);
    await primary.put(url).send(fields).expect(204); // 沒有變更，不留紀錄
    expect((await detail()).revisions).toEqual([]);

    await primary
      .put(url)
      .send({ ...fields, dosage: '2 顆', startsTomorrow: true })
      .expect(204);
    expect(await detail()).toMatchObject({ dosage: '1 顆', upcoming: { dosage: '2 顆' } });
    await primary
      .put(url)
      .send({ ...fields, dosage: '3 顆' })
      .expect(204); // 取代還沒生效的修改
    expect(await detail()).toMatchObject({ dosage: '3 顆', upcoming: null });
    expect((await detail()).revisions).toMatchObject([
      { changedByName: 'primary', before: { dosage: '2 顆' } },
      { before: { dosage: '1 顆', times: ['00:00'] } },
    ]);
    expect(await doses()).toEqual(past);
    expect(past.every(([, dosage]: string[]) => dosage === '1 顆')).toBe(true);

    await primary.post(`${url}/stop`).expect(204);
    await primary.put(url).send(fields).expect(400);
    await member.post(`${url}/resume`).send({}).expect(403);
    await primary.post(`${url}/resume`).send({}).expect(204);
    expect(await detail()).toMatchObject({ endDate: null, dosage: '3 顆' });
    expect(await doses()).toEqual(past);
  });

  it('更正健康數值會重新判斷分級，並保留原內容', async () => {
    const rule = `${base}/elders/${elderA}/alert-rules/HEART_RATE`;
    await primary.put(rule).send({ high: 150, orderedBy: '示範診所' }).expect(204);
    const reading = { value: 170, measuredAt: now() };
    const { id } = (
      await member
        .post(`${base}/health-records`)
        .send({ ...reading, elderId: elderA, type: 'HEART_RATE' })
        .expect(201)
    ).body;
    const url = `${base}/health-records/${id}`;
    const alerted = async () =>
      (await primary.get(`${base}/today?date=${today}`)).body.alerts.some((r: { id: string }) => r.id === id);
    expect(await alerted()).toBe(true);
    await caregiver
      .put(url)
      .send({ ...reading, value: 70 })
      .expect(404);
    await member
      .put(url)
      .send({ ...reading, value: 5 })
      .expect(400);
    await member
      .put(url)
      .send({ ...reading, value: 70 })
      .expect(204);
    await member
      .put(url)
      .send({ ...reading, value: 70 })
      .expect(204);
    expect(await alerted()).toBe(false);
    const { health } = (await primary.get(`${base}/elders/${elderA}`)).body;
    expect(health.find((r: { id: string }) => r.id === id)).toMatchObject({
      value: 70,
      isUrgent: false,
      revisions: [{ changedByName: 'member', before: { value: 170 } }],
    });
    await primary.delete(url).expect(204);
    await primary.delete(rule).expect(204);
  });
});

describe('上次到現在的變化', () => {
  it('居服員從自己上次記錄算起，看不到病史；第一次照顧時沒有內容', async () => {
    const briefs = async () =>
      (await caregiver.get(`${base}/today?date=${today}`).expect(200)).body.briefs.find(
        (b: { id: string }) => b.id === elderA,
      );
    // 前面的測試可能留下今天以前的紀錄，先清掉
    const past = new Date(`${today}T00:00:00+08:00`);
    await prisma.careLog.deleteMany({ where: { createdById: caregiverId, createdAt: { lt: past } } });
    await prisma.recordRevision.deleteMany({ where: { elderId: elderA, medicationId: null, healthRecordId: null } });
    expect((await briefs()).changes).toBeNull();

    const { id } = (await caregiver.post(`${base}/care-logs`).send(log(elderA, '上次')).expect(201)).body;
    const since = new Date(past.getTime() - 3_600_000);
    await prisma.careLog.update({ where: { id }, data: { createdAt: since } });
    const url = `${base}/elders/${elderA}`;
    await primary
      .put(url)
      .send({ ...elder('A'), notes: '走路要扶', chronicConditions: '高血壓' })
      .expect(200);
    await primary
      .put(url)
      .send({ ...elder('A 新名字'), notes: '走路要扶', chronicConditions: '高血壓' })
      .expect(200); // 只改姓名，不留紀錄
    expect(
      await prisma.recordRevision.count({ where: { elderId: elderA, medicationId: null, healthRecordId: null } }),
    ).toBe(1);

    const { changes } = await briefs();
    expect(changes).toMatchObject({ since: since.toISOString(), basis: 'LAST_RECORD' });
    expect(changes.profile).toEqual([{ field: 'notes', before: '靠左側說話', after: '走路要扶' }]);
    expect(JSON.stringify(changes)).not.toContain('高血壓');
  });

  it('交接單預設從上次喘息結束算起，也可以指定日期，並受權限限制', async () => {
    const id = (await primary.post(`${base}/elders`).send(elder('交接')).expect(201)).body.id;
    const url = `${base}/elders/${id}/changes`;
    const measure = (value: number, days: number) =>
      primary
        .post(`${base}/health-records`)
        .send({ elderId: id, type: 'HEART_RATE', value, measuredAt: `${addDays(today, days)}T00:00:00+08:00` })
        .expect(201);
    await measure(70, -10);
    await measure(80, -2);
    const get = async (q = '') => (await member.get(url + q).expect(200)).body;
    expect(await get()).toMatchObject({
      basis: 'RECENT',
      medications: [],
      profile: [],
      health: [{ before: { value: 70 }, after: { value: 80 } }],
    });
    expect(await get(`?since=${today}`)).toMatchObject({ basis: 'DATE', health: [] });

    await primary
      .post(`${base}/appointments`)
      .send({
        elderId: id,
        type: 'RESPITE',
        title: '喘息',
        startsAt: `${addDays(today, -20)}T10:00:00+08:00`,
        endsAt: `${addDays(today, -15)}T10:00:00+08:00`,
      })
      .expect(201);
    expect(await get()).toMatchObject({ basis: 'RESPITE', health: [{ before: null, after: { value: 80 } }] });

    await member.get(`${url}?since=${addDays(today, 1)}`).expect(400);
    await caregiver.get(`${base}/elders/${elderA}/changes`).expect(403);
    await outsider.get(`${otherBase}/elders/${id}/changes`).expect(404);
  });
});

describe('展示版', () => {
  it('一般網站沒有一鍵體驗', async () => {
    await request(app).post('/api/auth/demo').send({ role: 'primary' }).expect(404);
  });

  it('每位訪客有各自的示範家庭，不開放註冊，到期後全部清除', async () => {
    process.env.DEMO_MODE = '1';
    try {
      const enter = async (role: string) => {
        const agent = request.agent(app);
        await agent.post('/api/auth/demo').send({ role }).expect(201);
        const { body } = await agent.get('/api/auth/me').expect(200);
        return {
          agent,
          id: body.id as string,
          home: `/api/families/${body.memberships[0].familyId}`,
          role: body.memberships[0].role,
        };
      };
      const [a, b] = [await enter('primary'), await enter('caregiver')];
      expect([a.role, b.role]).toEqual(['PRIMARY', 'CAREGIVER']);
      expect((await a.agent.get(`${a.home}/elders`)).body).toHaveLength(2);
      expect((await b.agent.get(`${b.home}/elders`)).body).toHaveLength(2);
      await a.agent.get(`${b.home}/elders`).expect(404);
      await request(app)
        .post('/api/auth/register')
        .send({ email: 'x@example.test', password: PASSWORD, displayName: 'x' })
        .expect(400);

      const users = await prisma.user.count();
      await prisma.user.updateMany({
        where: { memberships: { some: { family: { members: { some: { userId: a.id } } } } } },
        data: { demoExpiresAt: new Date(0) },
      });
      await removeExpiredDemos();
      expect(await prisma.user.count()).toBe(users - 3);
      await a.agent.get('/api/auth/me').expect(401);
      await b.agent.get(`${b.home}/elders`).expect(200);
      await primary.get(`${base}/elders`).expect(200);
    } finally {
      delete process.env.DEMO_MODE;
    }
  });
});

describe('助理', () => {
  it.each([
    ['我想幫家裡的長輩申請居家服務，要怎麼開始？', 'info'],
    ['誰可以申請？', 'info'],
    ['血壓藥可以停藥嗎', 'medical'],
    ['媽媽突然叫不醒', 'urgent'],
    ['爸爸中風後可以申請長照嗎？', 'info'],
    ['中風復健有哪些服務', 'info'],
    ['爸爸中風了怎麼辦', 'urgent'],
    ['媽媽好像中風了，可以申請什麼', 'urgent'],
    ['爸爸突然中風', 'urgent'],
    ['中風後喘不過氣，想申請居家服務', 'urgent'],
    ['今天天氣', 'unknown'],
  ])('%s → %s', async (question, kind) => {
    const { body } = await primary.post('/api/assistant').send({ question }).expect(200);
    expect(body.kind).toBe(kind);
    if (kind === 'info') expect(body.source.url).toMatch(/^https:\/\/1966\.gov\.tw\//);
  });
});
