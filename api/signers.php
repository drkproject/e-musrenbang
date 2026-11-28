<?php
require_once __DIR__ . "/db.php";

$pdo = getPDO();
$method = $_SERVER["REQUEST_METHOD"];
$action = $_GET["action"] ?? "";
$data = readJsonBody();

if ($method === "GET") {
    $kelurahan = $_GET["kelurahan"] ?? null;
    if ($kelurahan) {
        $stmt = $pdo->prepare("SELECT * FROM ba_signers_kelurahan WHERE kelurahan = :k ORDER BY id ASC");
        $stmt->execute([":k" => $kelurahan]);
    } else {
        $stmt = $pdo->query("SELECT * FROM ba_signers_kelurahan ORDER BY kelurahan ASC, id ASC");
    }
    echo json_encode(["ok" => true, "data" => $stmt->fetchAll()]);
    exit;
}

if ($method === "POST" && $action === "reset_kelurahan") {
    $kelurahan = trim((string)($data["kelurahan"] ?? ""));
    $defaults = is_array($data["defaults"] ?? null) ? $data["defaults"] : [];
    if ($kelurahan === "") {
        http_response_code(400);
        echo json_encode(["ok" => false, "message" => "Kelurahan wajib diisi."]);
        exit;
    }

    $pdo->beginTransaction();
    try {
        $del = $pdo->prepare("DELETE FROM ba_signers_kelurahan WHERE kelurahan = :k");
        $del->execute([":k" => $kelurahan]);

        $ins = $pdo->prepare("INSERT INTO ba_signers_kelurahan (kelurahan, nama, jabatan, nip, selected) VALUES (:k, :n, :j, :nip, 1)");
        foreach ($defaults as $def) {
            $ins->execute([
                ":k" => $kelurahan,
                ":n" => trim((string)($def["nama"] ?? "")),
                ":j" => trim((string)($def["jabatan"] ?? "")),
                ":nip" => trim((string)($def["nip"] ?? "")),
            ]);
        }
        $pdo->commit();
        echo json_encode(["ok" => true]);
    } catch (Throwable $e) {
        $pdo->rollBack();
        http_response_code(500);
        echo json_encode(["ok" => false, "message" => $e->getMessage()]);
    }
    exit;
}

if ($method === "POST") {
    $nama = trim((string)($data["nama"] ?? ""));
    $jabatan = trim((string)($data["jabatan"] ?? ""));
    $kelurahan = trim((string)($data["kelurahan"] ?? ""));
    if ($nama === "" || $jabatan === "" || $kelurahan === "") {
        http_response_code(400);
        echo json_encode(["ok" => false, "message" => "Kelurahan, nama, dan jabatan wajib diisi."]);
        exit;
    }
    $stmt = $pdo->prepare("INSERT INTO ba_signers_kelurahan (kelurahan, nama, jabatan, nip, selected) VALUES (:k, :n, :j, :nip, :sel)");
    $stmt->execute([
        ":k" => $kelurahan,
        ":n" => $nama,
        ":j" => $jabatan,
        ":nip" => trim((string)($data["nip"] ?? "")),
        ":sel" => isset($data["selected"]) ? (!empty($data["selected"]) ? 1 : 0) : 1,
    ]);
    echo json_encode(["ok" => true, "id" => $pdo->lastInsertId()]);
    exit;
}

if ($method === "PUT" && $action === "select_all") {
    $kelurahan = trim((string)($data["kelurahan"] ?? ""));
    $selected = !empty($data["selected"]) ? 1 : 0;
    $stmt = $pdo->prepare("UPDATE ba_signers_kelurahan SET selected = :sel WHERE kelurahan = :k");
    $stmt->execute([":sel" => $selected, ":k" => $kelurahan]);
    echo json_encode(["ok" => true]);
    exit;
}

if ($method === "PUT") {
    $id = (int)($data["id"] ?? 0);
    if ($id <= 0) {
        http_response_code(400);
        echo json_encode(["ok" => false, "message" => "ID tidak valid."]);
        exit;
    }
    $stmt = $pdo->prepare("UPDATE ba_signers_kelurahan SET selected = :sel WHERE id = :id");
    $stmt->execute([
        ":sel" => !empty($data["selected"]) ? 1 : 0,
        ":id" => $id,
    ]);
    echo json_encode(["ok" => true]);
    exit;
}

if ($method === "DELETE") {
    $id = (int)($data["id"] ?? 0);
    if ($id > 0) {
        $stmt = $pdo->prepare("DELETE FROM ba_signers_kelurahan WHERE id = :id");
        $stmt->execute([":id" => $id]);
    }
    echo json_encode(["ok" => true]);
    exit;
}

http_response_code(405);
echo json_encode(["ok" => false, "message" => "Method tidak diizinkan."]);