export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

// 「不存在」與「沒有權限查看」都回 404，避免讓人用 ID 猜測資料是否存在
export const notFound = () => new ApiError(404, 'NOT_FOUND', '找不到這筆資料，或你沒有查看權限。');
export const forbidden = () => new ApiError(403, 'FORBIDDEN', '你的角色沒有這項操作的權限。');
export const badRequest = (message: string) => new ApiError(400, 'BAD_REQUEST', message);
/** 需要使用者再確認一次才能繼續，前端依 code 顯示確認選項 */
export const needsConfirm = (code: 'CONFIRM_ALLERGY' | 'CONFIRM_EARLY' | 'CONFIRM_OVERLAP', message: string) =>
  new ApiError(409, code, message);
export const conflict = (message: string) => new ApiError(409, 'CONFLICT', message);
