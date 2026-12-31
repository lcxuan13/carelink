import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext } from 'react';
import type { Elder, Member, Role, Session } from '../types';
import { api, ApiError } from './api';
import { showToast } from './toast';

export const sessionKey = ['session'];

/** 登入狀態。未登入時 data 為 null */
export const useSession = () =>
  useQuery({
    queryKey: sessionKey,
    queryFn: () =>
      api<Session>('/auth/me').catch((err) => {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }),
    staleTime: 60_000,
  });

/** 是否為線上展示版 */
export const useIsDemo = () =>
  useQuery({
    queryKey: ['config'],
    queryFn: () => api<{ demo: boolean }>('/auth/config'),
    staleTime: Infinity,
  }).data?.demo ?? false;

export interface Family {
  familyId: string;
  familyName: string;
  memberId: string;
  role: Role;
  /** API 路徑前綴 */
  base: string;
}

export const FamilyContext = createContext<Family | null>(null);

export function useFamily() {
  const family = useContext(FamilyContext);
  if (!family) throw new Error('useFamily 必須在 FamilyContext 內使用');
  return family;
}

export const useGet = <T>(path: string, options: { refetchInterval?: number } = {}) =>
  useQuery({ queryKey: ['data', path], queryFn: () => api<T>(path), placeholderData: keepPreviousData, ...options });

export const useElders = () => useGet<Elder[]>(`${useFamily().base}/elders`);
export const useMembers = () => useGet<Member[]>(`${useFamily().base}/members`);

/** 執行寫入，完成後重新讀取畫面上的資料。失敗時也重新讀取，因為多半是別人已先更新 */
export function useAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ run }: { run: () => Promise<unknown>; done?: string }) => run(),
    onSuccess: (_data, { done }) => done && showToast(done),
    onError: (err) => showToast(err.message, true),
    onSettled: () => client.invalidateQueries({ queryKey: ['data'] }),
  });
}
