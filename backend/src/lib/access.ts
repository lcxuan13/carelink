import type { FamilyMember, Prisma } from '@prisma/client';
import { notFound } from './errors.js';
import { prisma } from './prisma.js';

/**
 * 登入者可以看到的長輩。所有照護資料的查詢都必須套用這個條件：
 * 主要照顧者與家庭成員可看家庭內全部，居服員只能看被授權的長輩。
 */
export const visibleElder = (member: FamilyMember): Prisma.ElderWhereInput => ({
  familyId: member.familyId,
  archivedAt: null,
  ...(member.role === 'CAREGIVER' && { access: { some: { memberId: member.id } } }),
});

/** 日誌、任務、行程、耗材等「屬於某位長輩」的資料 */
export const visibleRecord = (member: FamilyMember) => ({
  familyId: member.familyId,
  elder: visibleElder(member),
});

export async function requireElder(member: FamilyMember, elderId: string) {
  const elder = await prisma.elder.findFirst({ where: { ...visibleElder(member), id: elderId } });
  if (!elder) throw notFound();
  return elder;
}

/** 回應中的成員資料只帶姓名，不帶 Email */
export const memberName = {
  select: { id: true, role: true, user: { select: { displayName: true } } },
} satisfies Prisma.FamilyMemberDefaultArgs;

export const elderName = { select: { id: true, name: true } } satisfies Prisma.ElderDefaultArgs;
