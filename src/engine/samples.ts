import type { TargetRuntime } from './types';

export interface LuaSample {
  id: string;
  name: string;
  target: TargetRuntime;
  code: string;
}

export const LUA_SAMPLES: LuaSample[] = [
  {
    id: 'inventory',
    name: 'Sistem Inventori',
    target: 'universal',
    code: `-- Sistem inventori sederhana (Lua 5.1 - 5.4)
local function buatInventori(kapasitas)
  local daftar = {}
  local total = 0

  local function tambahItem(nama, jumlah)
    if total + jumlah > kapasitas then
      print("Kapasitas penuh untuk item: " .. nama)
      return false
    end
    daftar[nama] = (daftar[nama] or 0) + jumlah
    total = total + jumlah
    return true
  end

  local function ringkasan()
    print("=== Isi Inventori (" .. total .. "/" .. kapasitas .. ") ===")
    for nama, jumlah in pairs(daftar) do
      print("- " .. nama .. ": " .. tostring(jumlah))
    end
  end

  return {
    tambah = tambahItem,
    cetak = ringkasan,
  }
end

local tas = buatInventori(50)
tas.tambah("Ramuan HP", 12)
tas.tambah("Pedang Besi", 1)
tas.tambah("Koin Emas", 25)
tas.cetak()
`,
  },
  {
    id: 'roblox',
    name: 'Roblox Luau',
    target: 'luau',
    code: `-- Contoh skrip speed boost & notifikasi pemain (Luau)
local Players = game:GetService("Players")
local TweenService = game:GetService("TweenService")

local DEFAULT_SPEED = 16
local BOOST_SPEED = 32
local BOOST_DURATION = 5

local function aktifkanBoost(karakter, durasi)
  local humanoid = karakter:FindFirstChildOfClass("Humanoid")
  if not humanoid then
    return
  end

  local kecepatanAwal = humanoid.WalkSpeed
  humanoid.WalkSpeed = BOOST_SPEED
  print("Boost aktif untuk " .. karakter.Name)

  task.delay(durasi or BOOST_DURATION, function()
    if humanoid and humanoid.Parent then
      humanoid.WalkSpeed = kecepatanAwal or DEFAULT_SPEED
      print("Boost selesai untuk " .. karakter.Name)
    end
  end)
end

Players.PlayerAdded:Connect(function(player)
  player.CharacterAdded:Connect(function(char)
    aktifkanBoost(char, 4)
  end)
end)
`,
  },
  {
    id: 'fivem',
    name: 'FiveM Client',
    target: 'lua53',
    code: `-- Utilitas notifikasi & cooldown command FiveM
local lastUsed = 0
local COOLDOWN_MS = 5000

local function tampilkanPesan(teks)
  TriggerEvent("chat:addMessage", {
    color = { 59, 130, 246 },
    multiline = false,
    args = { "Server", teks },
  })
end

RegisterCommand("healme", function()
  local sekarang = GetGameTimer()
  local sisa = COOLDOWN_MS - (sekarang - lastUsed)

  if sisa > 0 then
    local detik = math.ceil(sisa / 1000)
    tampilkanPesan("Tunggu " .. detik .. " detik lagi sebelum memakai perintah ini.")
    return
  end

  local ped = PlayerPedId()
  SetEntityHealth(ped, 200)
  lastUsed = sekarang
  tampilkanPesan("Darah karakter berhasil dipulihkan.")
end, false)
`,
  },
  {
    id: 'math',
    name: 'Algoritma Prima',
    target: 'universal',
    code: `-- Pencari bilangan prima dengan Sieve sederhana
local function cariPrima(batas)
  local ditandai = {}
  local hasil = {}

  for angka = 2, batas do
    if not ditandai[angka] then
      table.insert(hasil, angka)
      for kelipatan = angka * angka, batas, angka do
        ditandai[kelipatan] = true
      end
    end
  end

  return hasil
end

local daftarPrima = cariPrima(40)
print("Total prima <= 40: " .. #daftarPrima)
print(table.concat(daftarPrima, ", "))
`,
  },
];
