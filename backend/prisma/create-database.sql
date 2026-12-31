-- 在 MySQL Workbench 用 root 連線後執行。
-- 先把「請改成你的密碼」換掉（建議只用英文和數字），並把同一組密碼填進 backend/.env。

CREATE DATABASE IF NOT EXISTS carelink CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS carelink_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 專用帳號只能使用這兩個資料庫，不要讓程式用 root 連線
CREATE USER IF NOT EXISTS 'carelink'@'localhost' IDENTIFIED BY '請改成你的密碼';
GRANT ALL PRIVILEGES ON carelink.* TO 'carelink'@'localhost';
GRANT ALL PRIVILEGES ON carelink_test.* TO 'carelink'@'localhost';
