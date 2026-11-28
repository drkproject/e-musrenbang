CREATE DATABASE IF NOT EXISTS e_musrenbang_mulyorejo
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE e_musrenbang_mulyorejo;

-- 1. Tabel Akun Wilayah (Kecamatan & 6 Kelurahan)
CREATE TABLE IF NOT EXISTS users_wilayah (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(50) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('kecamatan', 'kelurahan') NOT NULL DEFAULT 'kelurahan',
  kelurahan VARCHAR(100) DEFAULT NULL,
  label VARCHAR(150) NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 2. Tabel Pengaturan Sistem (Tahun Anggaran Aktif)
CREATE TABLE IF NOT EXISTS app_settings (
  setting_key VARCHAR(100) PRIMARY KEY,
  setting_value VARCHAR(255) NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 3. Tabel Usulan RW
CREATE TABLE IF NOT EXISTS usulan_rw (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tahun VARCHAR(10) NOT NULL DEFAULT '2027',
  kelurahan VARCHAR(100) NOT NULL,
  rw VARCHAR(30) NOT NULL,
  rt VARCHAR(30) DEFAULT '',
  bidang VARCHAR(100) NOT NULL,
  judul VARCHAR(255) NOT NULL,
  lokasi VARCHAR(255) NOT NULL,
  urgensi TINYINT UNSIGNED NOT NULL DEFAULT 65,
  dampak TINYINT UNSIGNED NOT NULL DEFAULT 70,
  kesiapan TINYINT UNSIGNED NOT NULL DEFAULT 100,
  skor TINYINT UNSIGNED NOT NULL DEFAULT 70,
  status ENUM('Menjadi Bahan Pertimbangan', 'Menjadi Prioritas') NOT NULL DEFAULT 'Menjadi Bahan Pertimbangan',
  perhatian_kecamatan TINYINT(1) NOT NULL DEFAULT 0,
  catatan_kecamatan TEXT DEFAULT NULL,
  koordinat VARCHAR(100) DEFAULT '',
  foto LONGTEXT DEFAULT NULL,
  anggaran BIGINT UNSIGNED NOT NULL DEFAULT 0,
  pengusul VARCHAR(150) NOT NULL,
  tanggal VARCHAR(50) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_tahun_kelurahan (tahun, kelurahan),
  INDEX idx_skor_status (skor, status),
  INDEX idx_perhatian (perhatian_kecamatan)
) ENGINE=InnoDB;

-- 4. Tabel Penanda Tangan Berita Acara per Kelurahan
CREATE TABLE IF NOT EXISTS ba_signers_kelurahan (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  kelurahan VARCHAR(100) NOT NULL,
  nama VARCHAR(150) NOT NULL,
  jabatan VARCHAR(150) NOT NULL,
  nip VARCHAR(100) DEFAULT '',
  selected TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_kelurahan (kelurahan)
) ENGINE=InnoDB;

-- Data Awal Pengaturan Tahun Anggaran
INSERT INTO app_settings (setting_key, setting_value) VALUES
  ('active_input_year', '2027'),
  ('view_year', '2027')
ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value);

-- Data Awal Akun Wilayah (ganti password_hash di lingkungan produksi)
INSERT INTO users_wilayah (username, password_hash, role, kelurahan, label) VALUES
  ('kecamatan', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'kecamatan', NULL, 'Tim Verifikator Kecamatan Mulyorejo'),
  ('mulyorejo', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'kelurahan', 'Mulyorejo', 'Operator Kelurahan Mulyorejo'),
  ('kalijudan', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'kelurahan', 'Kalijudan', 'Operator Kelurahan Kalijudan'),
  ('kejawan', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'kelurahan', 'Kejawan Putih Tambak', 'Operator Kelurahan Kejawan Putih Tambak'),
  ('sutorejo', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'kelurahan', 'Dukuh Sutorejo', 'Operator Kelurahan Dukuh Sutorejo'),
  ('kalisari', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'kelurahan', 'Kalisari', 'Operator Kelurahan Kalisari'),
  ('manyar', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'kelurahan', 'Manyar Sabrangan', 'Operator Kelurahan Manyar Sabrangan')
ON DUPLICATE KEY UPDATE label = VALUES(label);