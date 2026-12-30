-- Nalla Neram — MySQL schema (single file, idempotent).
--
-- Two ways to use this, either one works:
--   1. Import this file in phpMyAdmin into the database you created in
--      hPanel (select the database first, then Import).
--   2. Do nothing: the server runs this exact file automatically on
--      first boot and creates any missing tables.
--
-- Safe to run more than once: every statement is
-- CREATE TABLE IF NOT EXISTS and nothing is dropped. On upgrade from the old three timings, the server adds the six new daily-chart columns, copies 11:05/14:05/18:05 values to 11:00/14:10/18:10, and drops the old columns.
-- Requires MySQL 5.7+ / MariaDB 10.2+ (Hostinger shared hosting is fine).
-- Timestamps are DATETIME(3) stored in UTC by the app.

CREATE TABLE IF NOT EXISTS admins (
  id INT NOT NULL AUTO_INCREMENT,
  username VARCHAR(191) NOT NULL,
  email VARCHAR(255) NOT NULL,
  display_name VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  password_salt VARCHAR(255) NOT NULL,
  recovery_hash VARCHAR(255) NOT NULL,
  recovery_salt VARCHAR(255) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY admins_username_unique (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  id INT NOT NULL AUTO_INCREMENT,
  admin_id INT NOT NULL,
  token_hash VARCHAR(191) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY sessions_token_hash_unique (token_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS login_otp_challenges (
  id INT NOT NULL AUTO_INCREMENT,
  challenge_token_hash VARCHAR(64) NOT NULL,
  admin_id INT NOT NULL,
  otp_hash VARCHAR(64) NOT NULL,
  otp_salt VARCHAR(64) NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  expires_at DATETIME(3) NOT NULL,
  last_sent_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY login_otp_challenges_token_hash_unique (challenge_token_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS results (
  id INT NOT NULL AUTO_INCREMENT,
  result_date VARCHAR(10) NOT NULL,
  number VARCHAR(32) NOT NULL,
  draw_name VARCHAR(255) NOT NULL DEFAULT '',
  draw_code VARCHAR(64) NULL,
  draw_time VARCHAR(5) NULL,
  first_prize_amount BIGINT NULL,
  first_prize_ticket VARCHAR(64) NULL,
  second_prize_amount BIGINT NULL,
  second_prize_ticket VARCHAR(64) NULL,
  third_prize_amount BIGINT NULL,
  third_prize_ticket VARCHAR(64) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  publish_at DATETIME(3) NULL,
  published_at DATETIME(3) NULL,
  is_sample TINYINT NOT NULL DEFAULT 0,
  pdf_blob_key VARCHAR(512) NULL,
  pdf_name VARCHAR(255) NULL,
  pdf_size INT NULL,
  created_by VARCHAR(191) NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY results_result_date_unique (result_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS guessing_numbers (
  id INT NOT NULL AUTO_INCREMENT,
  portal VARCHAR(20) NOT NULL DEFAULT 'nalla_neram',
  guess_date VARCHAR(10) NOT NULL,
  numbers TEXT NOT NULL,
  is_published TINYINT NOT NULL DEFAULT 1,
  is_sample TINYINT NOT NULL DEFAULT 0,
  created_by VARCHAR(191) NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY guessing_numbers_portal_date_idx (portal, guess_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS daily_chart_entries (
  id INT NOT NULL AUTO_INCREMENT,
  entry_date VARCHAR(10) NOT NULL,
  slot_1100 VARCHAR(16) NULL,
  slot_1310 VARCHAR(16) NULL,
  slot_1410 VARCHAR(16) NULL,
  slot_1710 VARCHAR(16) NULL,
  slot_1810 VARCHAR(16) NULL,
  slot_2010 VARCHAR(16) NULL,
  is_published TINYINT NOT NULL DEFAULT 1,
  is_sample TINYINT NOT NULL DEFAULT 0,
  created_by VARCHAR(191) NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY daily_chart_entries_entry_date_unique (entry_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS kerala_lottery_results (
  id INT NOT NULL AUTO_INCREMENT,
  result_date VARCHAR(10) NOT NULL,
  draw_name VARCHAR(255) NOT NULL DEFAULT '',
  draw_code VARCHAR(64) NULL,
  winning_number VARCHAR(32) NOT NULL,
  first_prize_amount BIGINT NULL,
  is_published TINYINT NOT NULL DEFAULT 1,
  is_sample TINYINT NOT NULL DEFAULT 0,
  created_by VARCHAR(191) NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY kerala_lottery_results_result_date_unique (result_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS year_chart_entries (
  id INT NOT NULL AUTO_INCREMENT,
  chart VARCHAR(20) NOT NULL,
  entry_date VARCHAR(10) NOT NULL,
  number VARCHAR(32) NOT NULL,
  slot_1100 VARCHAR(32) NULL,
  slot_1310 VARCHAR(32) NULL,
  slot_1410 VARCHAR(32) NULL,
  slot_1710 VARCHAR(32) NULL,
  slot_1810 VARCHAR(32) NULL,
  slot_2010 VARCHAR(32) NULL,
  is_published TINYINT NOT NULL DEFAULT 1,
  is_sample TINYINT NOT NULL DEFAULT 0,
  created_by VARCHAR(191) NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY year_chart_entries_chart_date_idx (chart, entry_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS roller_results (
  id INT NOT NULL AUTO_INCREMENT,
  draw_date VARCHAR(10) NOT NULL,
  slot VARCHAR(5) NOT NULL,
  number VARCHAR(32) NOT NULL,
  publish_at DATETIME(3) NULL,
  is_sample TINYINT NOT NULL DEFAULT 0,
  created_by VARCHAR(191) NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY roller_results_draw_date_slot_idx (draw_date, slot)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS settings (
  id INT NOT NULL,
  site_name VARCHAR(255) NOT NULL DEFAULT 'Nalla Neram',
  tagline VARCHAR(255) NOT NULL DEFAULT 'Your daily number, right on time.',
  hero_label VARCHAR(255) NOT NULL DEFAULT 'KL Nalla Neram BR',
  hero_box_one VARCHAR(255) NOT NULL DEFAULT '',
  hero_box_two VARCHAR(255) NOT NULL DEFAULT '',
  hero_boxes_enabled TINYINT NOT NULL DEFAULT 1,
  countdown_enabled TINYINT NOT NULL DEFAULT 1,
  countdown_target_at DATETIME(3) NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
  default_publish_time VARCHAR(5) NOT NULL DEFAULT '11:00',
  archive_years INT NOT NULL DEFAULT 2,
  sample_data_seeded TINYINT NOT NULL DEFAULT 0,
  kerala_sample_seeded TINYINT NOT NULL DEFAULT 0,
  year_chart_sample_seeded TINYINT NOT NULL DEFAULT 0,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS activity_log (
  id INT NOT NULL AUTO_INCREMENT,
  admin_name VARCHAR(255) NOT NULL,
  action VARCHAR(191) NOT NULL,
  details TEXT NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

