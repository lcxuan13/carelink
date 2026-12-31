-- 線上展示版為每位訪客建立的暫時帳號，到期後連同資料一起刪除。一般帳號為 NULL
ALTER TABLE `users` ADD COLUMN `demo_expires_at` DATETIME(3) NULL;
CREATE INDEX `users_demo_expires_at_idx` ON `users`(`demo_expires_at`);
