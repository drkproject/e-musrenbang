<?php
require_once __DIR__ . "/db.php";

$pdo = getPDO();
$method = $_SERVER["REQUEST_METHOD"];
$action = $_GET["action"] ?? "";
$data = readJsonBody();

if ($method === "GET" && $action === "get_settings") {
    $stmt = $pdo->query("SELECT setting_key, setting_value FROM app_settings");
    $settings = [];
    foreach ($stmt->fetchAll() as $row) {
        $settings[$row["setting_key"]] = $row["setting_value"];
    }
    echo json_encode(["ok" => true, "settings" => $settings]);
    exit;
}

if ($method === "POST" && $action === "set_active_year") {
    $year = preg_replace("/[^0-9]/", "", (string)($data["activeInputYear"] ?? "2027"));
    if ($year === "") $year = "2027";
    $stmt = $pdo->prepare("INSERT INTO app_settings (setting_key, setting_value) VALUES ('active_input_year', :y) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)");
    $stmt->execute([":y" => $year]);
    echo json_encode(["ok" => true, "activeInputYear" => $year]);
    exit;
}

if ($method === "POST" && $action === "bulk_import") {
    $mode = ($data["mode"] ?? "merge") === "replace" ? "replace" : "merge";
    $usulanList = is_array($data["usulan_rw"] ?? null) ? $data["usulan_rw"] : [];
    $signersList = is_array($data["ba_signers_kelurahan"] ?? null) ? $data["ba_signers_kelurahan"] : [];

    $pdo->beginTransaction();
    try {
        if ($mode === "replace") {
            $pdo->exec("DELETE FROM usulan_rw");
            if (!empty($signersList)) {
                $pdo->exec("DELETE FROM ba_signers_kelurahan");
            }
        }

        $stmtUsulan = $pdo->prepare("INSERT INTO usulan_rw (
            tahun, kelurahan, rw, rt, bidang, judul, lokasi,
            urgensi, dampak, kesiapan, skor, status,
            perhatian_kecamatan, catatan_kecamatan, koordinat, foto,
            anggaran, pengusul, tanggal
        ) VALUES (
            :tahun, :kelurahan, :rw, :rt, :bidang, :judul, :lokasi,
            :urgensi, :dampak, :kesiapan, :skor, :status,
            :perhatian_kecamatan, :catatan_kecamatan, :koordinat, :foto,
            :anggaran, :pengusul, :tanggal
        )");

        foreach ($usulanList as $row) {
            $stmtUsulan->execute([
                ":tahun" => (string)($row["tahun"] ?? "2027"),
                ":kelurahan" => trim((string)($row["kelurahan"] ?? "")),
                ":rw" => trim((string)($row["rw"] ?? "")),
                ":rt" => trim((string)($row["rt"] ?? "")),
                ":bidang" => trim((string)($row["bidang"] ?? "")),
                ":judul" => trim((string)($row["judul"] ?? "")),
                ":lokasi" => trim((string)($row["lokasi"] ?? "")),
                ":urgensi" => (int)($row["urgensi"] ?? 65),
                ":dampak" => (int)($row["dampak"] ?? 70),
                ":kesiapan" => (int)($row["kesiapan"] ?? 100),
                ":skor" => (int)($row["skor"] ?? 70),
                ":status" => ($row["status"] ?? "") === "Menjadi Prioritas" ? "Menjadi Prioritas" : "Menjadi Bahan Pertimbangan",
                ":perhatian_kecamatan" => !empty($row["perhatianKecamatan"]) ? 1 : 0,
                ":catatan_kecamatan" => trim((string)($row["catatanKecamatan"] ?? "")),
                ":koordinat" => trim((string)($row["koordinat"] ?? "")),
                ":foto" => $row["foto"] ?? null,
                ":anggaran" => (int)($row["anggaran"] ?? 0),
                ":pengusul" => trim((string)($row["pengusul"] ?? "")),
                ":tanggal" => trim((string)($row["tanggal"] ?? date("d M Y"))),
            ]);
        }

        if ($mode === "replace" && !empty($signersList)) {
            $stmtSigner = $pdo->prepare("INSERT INTO ba_signers_kelurahan (kelurahan, nama, jabatan, nip, selected) VALUES (:k, :n, :j, :nip, :sel)");
            foreach ($signersList as $s) {
                $stmtSigner->execute([
                    ":k" => trim((string)($s["kelurahan"] ?? "")),
                    ":n" => trim((string)($s["nama"] ?? "")),
                    ":j" => trim((string)($s["jabatan"] ?? "")),
                    ":nip" => trim((string)($s["nip"] ?? "")),
                    ":sel" => !empty($s["selected"]) ? 1 : 0,
                ]);
            }
        }

        $pdo->commit();
        echo json_encode(["ok" => true, "imported" => count($usulanList)]);
    } catch (Throwable $e) {
        $pdo->rollBack();
        http_response_code(500);
        echo json_encode(["ok" => false, "message" => $e->getMessage()]);
    }
    exit;
}

if ($method === "GET") {
    $tahun = $_GET["tahun"] ?? null;
    $kelurahan = $_GET["kelurahan"] ?? null;

    $sql = "SELECT * FROM usulan_rw WHERE 1=1";
    $params = [];
    if ($tahun) {
        $sql .= " AND tahun = :tahun";
        $params[":tahun"] = $tahun;
    }
    if ($kelurahan && $kelurahan !== "Semua") {
        $sql .= " AND kelurahan = :kelurahan";
        $params[":kelurahan"] = $kelurahan;
    }
    $sql .= " ORDER BY skor DESC, perhatian_kecamatan DESC, id DESC";

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    echo json_encode(["ok" => true, "data" => $stmt->fetchAll()]);
    exit;
}

if ($method === "POST") {
    $sql = "INSERT INTO usulan_rw (
        tahun, kelurahan, rw, rt, bidang, judul, lokasi,
        urgensi, dampak, kesiapan, skor, status,
        perhatian_kecamatan, catatan_kecamatan, koordinat, foto,
        anggaran, pengusul, tanggal
    ) VALUES (
        :tahun, :kelurahan, :rw, :rt, :bidang, :judul, :lokasi,
        :urgensi, :dampak, :kesiapan, :skor, :status,
        :perhatian_kecamatan, :catatan_kecamatan, :koordinat, :foto,
        :anggaran, :pengusul, :tanggal
    )";
    $stmt = $pdo->prepare($sql);
    $stmt->execute([
        ":tahun" => (string)($data["tahun"] ?? "2027"),
        ":kelurahan" => trim((string)($data["kelurahan"] ?? "")),
        ":rw" => trim((string)($data["rw"] ?? "")),
        ":rt" => trim((string)($data["rt"] ?? "")),
        ":bidang" => trim((string)($data["bidang"] ?? "")),
        ":judul" => trim((string)($data["judul"] ?? "")),
        ":lokasi" => trim((string)($data["lokasi"] ?? "")),
        ":urgensi" => (int)($data["urgensi"] ?? 65),
        ":dampak" => (int)($data["dampak"] ?? 70),
        ":kesiapan" => (int)($data["kesiapan"] ?? 100),
        ":skor" => (int)($data["skor"] ?? 70),
        ":status" => ($data["status"] ?? "") === "Menjadi Prioritas" ? "Menjadi Prioritas" : "Menjadi Bahan Pertimbangan",
        ":perhatian_kecamatan" => !empty($data["perhatianKecamatan"]) ? 1 : 0,
        ":catatan_kecamatan" => trim((string)($data["catatanKecamatan"] ?? "")),
        ":koordinat" => trim((string)($data["koordinat"] ?? "")),
        ":foto" => $data["foto"] ?? null,
        ":anggaran" => (int)($data["anggaran"] ?? 0),
        ":pengusul" => trim((string)($data["pengusul"] ?? "")),
        ":tanggal" => trim((string)($data["tanggal"] ?? date("d M Y"))),
    ]);
    echo json_encode(["ok" => true, "id" => $pdo->lastInsertId()]);
    exit;
}

if ($method === "PUT") {
    $id = (int)($data["id"] ?? 0);
    if ($id <= 0) {
        http_response_code(400);
        echo json_encode(["ok" => false, "message" => "ID usulan tidak valid."]);
        exit;
    }

    $sql = "UPDATE usulan_rw SET
        tahun = :tahun,
        kelurahan = :kelurahan,
        rw = :rw,
        rt = :rt,
        bidang = :bidang,
        judul = :judul,
        lokasi = :lokasi,
        urgensi = :urgensi,
        dampak = :dampak,
        kesiapan = :kesiapan,
        skor = :skor,
        status = :status,
        perhatian_kecamatan = :perhatian_kecamatan,
        catatan_kecamatan = :catatan_kecamatan,
        koordinat = :koordinat,
        foto = :foto,
        anggaran = :anggaran,
        pengusul = :pengusul
    WHERE id = :id";
    $stmt = $pdo->prepare($sql);
    $stmt->execute([
        ":id" => $id,
        ":tahun" => (string)($data["tahun"] ?? "2027"),
        ":kelurahan" => trim((string)($data["kelurahan"] ?? "")),
        ":rw" => trim((string)($data["rw"] ?? "")),
        ":rt" => trim((string)($data["rt"] ?? "")),
        ":bidang" => trim((string)($data["bidang"] ?? "")),
        ":judul" => trim((string)($data["judul"] ?? "")),
        ":lokasi" => trim((string)($data["lokasi"] ?? "")),
        ":urgensi" => (int)($data["urgensi"] ?? 65),
        ":dampak" => (int)($data["dampak"] ?? 70),
        ":kesiapan" => (int)($data["kesiapan"] ?? 100),
        ":skor" => (int)($data["skor"] ?? 70),
        ":status" => ($data["status"] ?? "") === "Menjadi Prioritas" ? "Menjadi Prioritas" : "Menjadi Bahan Pertimbangan",
        ":perhatian_kecamatan" => !empty($data["perhatianKecamatan"]) ? 1 : 0,
        ":catatan_kecamatan" => trim((string)($data["catatanKecamatan"] ?? "")),
        ":koordinat" => trim((string)($data["koordinat"] ?? "")),
        ":foto" => $data["foto"] ?? null,
        ":anggaran" => (int)($data["anggaran"] ?? 0),
        ":pengusul" => trim((string)($data["pengusul"] ?? "")),
    ]);
    echo json_encode(["ok" => true]);
    exit;
}

if ($method === "DELETE") {
    $ids = $data["ids"] ?? [];
    if (!is_array($ids) || empty($ids)) {
        http_response_code(400);
        echo json_encode(["ok" => false, "message" => "Tidak ada ID yang dipilih untuk dihapus."]);
        exit;
    }
    $cleanIds = array_values(array_filter(array_map("intval", $ids), fn($v) => $v > 0));
    if (empty($cleanIds)) {
        echo json_encode(["ok" => true, "deleted" => 0]);
        exit;
    }
    $placeholders = implode(",", array_fill(0, count($cleanIds), "?"));
    $stmt = $pdo->prepare("DELETE FROM usulan_rw WHERE id IN ($placeholders)");
    $stmt->execute($cleanIds);
    echo json_encode(["ok" => true, "deleted" => $stmt->rowCount()]);
    exit;
}

http_response_code(405);
echo json_encode(["ok" => false, "message" => "Method tidak diizinkan."]);