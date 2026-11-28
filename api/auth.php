<?php
require_once __DIR__ . "/db.php";

$pdo = getPDO();
$action = $_GET["action"] ?? "login";
$data = readJsonBody();

if ($action === "login") {
    $username = strtolower(trim($data["username"] ?? ""));
    $password = trim($data["password"] ?? "");

    $stmt = $pdo->prepare("SELECT id, username, password_hash, role, kelurahan, label FROM users_wilayah WHERE username = :u LIMIT 1");
    $stmt->execute([":u" => $username]);
    $user = $stmt->fetch();

    if (!$user || !password_verify($password, $user["password_hash"])) {
        http_response_code(401);
        echo json_encode(["ok" => false, "message" => "Username atau PIN/Password tidak sesuai."]);
        exit;
    }

    unset($user["password_hash"]);
    echo json_encode(["ok" => true, "user" => $user]);
    exit;
}

if ($action === "change_password") {
    $username = strtolower(trim($data["username"] ?? ""));
    $newPass = trim($data["password"] ?? "");
    if ($username === "" || $newPass === "") {
        http_response_code(400);
        echo json_encode(["ok" => false, "message" => "Username dan password baru wajib diisi."]);
        exit;
    }

    $hash = password_hash($newPass, PASSWORD_DEFAULT);
    $stmt = $pdo->prepare("UPDATE users_wilayah SET password_hash = :h WHERE username = :u");
    $stmt->execute([":h" => $hash, ":u" => $username]);
    echo json_encode(["ok" => true, "message" => "Password berhasil diperbarui."]);
    exit;
}

http_response_code(400);
echo json_encode(["ok" => false, "message" => "Aksi tidak dikenali."]);