interface GuideViewProps {
  onGoToEditor: () => void;
}

const PASS_DOCS = [
  {
    num: '01.',
    title: 'Hapus Komentar',
    desc: 'Menghilangkan komentar satu baris (--) dan komentar panjang (--[[...]], --[=[...]=]) tanpa menyentuh isi string literal.',
  },
  {
    num: '02.',
    title: 'Rename Variabel Lokal',
    desc: 'Mengganti nama variabel local, local function, parameter fungsi, dan variabel loop for berdasarkan cakupan blok. Global API (print, game, math, pairs), properti tabel (obj.Name), method (obj:Connect), dan kunci literal ({ total = 1 }) tetap aman.',
  },
  {
    num: '03.',
    title: 'Enkripsi String (Rolling-XOR)',
    desc: 'Memindahkan seluruh literal string ke pool konstanta teracak yang dienkripsi dengan rolling-XOR. Dekoder memakai aritmetika modular Lua murni tanpa bit32 sehingga berjalan di Lua 5.1 sampai 5.4 dan Luau. String yang sudah didekode di-cache agar loop tetap cepat.',
  },
  {
    num: '04.',
    title: 'Obfuskasi Angka',
    desc: 'Mengubah literal bilangan bulat aman menjadi ekspresi aritmetika bertanda kurung yang ekuivalen (penjumlahan, pengurangan, perkalian) untuk menyamarkan konstanta seperti kecepatan, durasi, atau ID.',
  },
  {
    num: '05.',
    title: 'Sisipkan Junk Code',
    desc: 'Menyisipkan blok do ... end dengan predikat yang selalu bernilai false di awal blok yang aman secara sintaks (tidak pernah diletakkan setelah return atau break).',
  },
  {
    num: '06.',
    title: 'Anti-Tamper Guard',
    desc: 'Menambahkan pemeriksaan debug.gethook di dalam pcall. Jika skrip dijalankan di lingkungan sandbox seperti Roblox Luau yang tidak memiliki library debug penuh, guard akan dilewati dengan aman tanpa error.',
  },
  {
    num: '07.',
    title: 'Payload Loader',
    desc: 'Membungkus seluruh hasil transformasi ke dalam array byte terenkripsi (affine shift + rolling-XOR), memecahnya ke beberapa chunk yang diacak, lalu menyusun dan mengeksekusinya via loadstring atau load sembari meneruskan argumen vararg (...).',
  },
  {
    num: '08.',
    title: 'VM Dispatch (atas Payload Loader)',
    desc: 'Mengganti loop rekonstruksi byte biasa dengan interpreter program-counter kecil: instruksi nyata (gabungkan chunk) diselingi instruksi umpan (noop) di satu pita datar, dan ID opcode-nya diacak ulang setiap build/seed. Hanya memproteksi tahap loader, bukan virtualisasi penuh semantik Lua.',
  },
  {
    num: '09.',
    title: 'Minify Whitespace',
    desc: 'Memadatkan spasi dan baris baru dengan tetap menjaga pemisah token wajib (seperti antara dua kata kunci, atau mencegah tanda minus ganda menjadi komentar --).',
  },
];

const COMPAT_ROWS = [
  { runtime: 'Universal (5.1 – 5.4)', rename: 'Penuh', strings: 'Penuh (pure XOR)', loader: '(loadstring or load)', tamper: 'Aman via pcall' },
  { runtime: 'Luau / Roblox', rename: 'Penuh', strings: 'Penuh (skip backtick)', loader: 'loadstring*', tamper: 'Aman via pcall' },
  { runtime: 'Lua 5.1 / LuaJIT', rename: 'Penuh', strings: 'Penuh (pure XOR)', loader: 'loadstring', tamper: 'Penuh' },
  { runtime: 'Lua 5.3 / 5.4 (FiveM)', rename: 'Penuh', strings: 'Penuh (pure XOR)', loader: 'load', tamper: 'Aman via pcall' },
];

export function GuideView({ onGoToEditor }: GuideViewProps) {
  return (
    <main className="flex-1 overflow-y-auto px-4 lg:px-8 py-8 neu-base dead-screen-boot">
      <div className="max-w-4xl mx-auto space-y-10">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">
              Panduan &amp; Kompatibilitas
            </h1>
            <p className="text-sm neu-text-dim mt-1 max-w-2xl">
              Seluruh proses tokenisasi, validasi, dan enkripsi berjalan 100% lokal di browser Anda tanpa mengirim kode ke server.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToEditor}
            className="neu-btn px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            Kembali ke Editor
          </button>
        </div>

        {/* Passes list */}
        <section>
          <h2 className="font-display text-lg font-semibold mb-4">
            Daftar Lapisan Transformasi
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
            {PASS_DOCS.map((item) => (
              <div
                key={item.num}
                className="neu-panel-sm px-4 py-4"
              >
                <h3 className="text-sm font-semibold">
                  <span className="font-mono neu-text-dim mr-1.5">
                    {item.num}
                  </span>
                  {item.title}
                </h3>
                <p className="text-sm neu-text-dim mt-1.5 leading-relaxed">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Compatibility matrix */}
        <section>
          <h2 className="font-display text-lg font-semibold mb-3">
            Matriks Kompatibilitas Runtime
          </h2>
          <div className="neu-panel overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="neu-divider text-xs font-medium neu-text-dim">
                  <th className="py-2.5 px-4">Target Runtime</th>
                  <th className="py-2.5 px-3">Rename Lokal</th>
                  <th className="py-2.5 px-3">Enkripsi String</th>
                  <th className="py-2.5 px-3">Loader</th>
                  <th className="py-2.5 px-4">Anti-Tamper</th>
                </tr>
              </thead>
              <tbody className="">
                {COMPAT_ROWS.map((row) => (
                  <tr key={row.runtime}>
                    <td className="py-2.5 px-4 font-medium whitespace-nowrap">
                      {row.runtime}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {row.rename}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {row.strings}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-xs whitespace-nowrap">
                      {row.loader}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      {row.tamper}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs neu-text-dim mt-2.5">
            * Pada Roblox Studio standar, <code className="font-mono">loadstring</code> hanya berjalan di server bila properti <code className="font-mono">ServerScriptService.LoadStringEnabled</code> diaktifkan. Untuk LocalScript tanpa loader, gunakan preset <strong>Tinggi</strong> (tanpa Payload Loader).
          </p>
        </section>

        {/* Practical tips */}
        <section className="pb-8 pt-6">
          <h2 className="font-display text-lg font-semibold mb-3">
            Tips Penggunaan
          </h2>
          <ul className="space-y-2 text-sm neu-text-dim list-disc pl-5">
            <li>
              Gunakan pintasan <kbd className="neu-btn font-mono text-xs px-1.5 py-0.5">Ctrl</kbd> + <kbd className="neu-btn font-mono text-xs px-1.5 py-0.5">Enter</kbd> untuk menjalankan obfuscate langsung dari editor.
            </li>
            <li>
              Simpan nilai <strong>Seed Acak</strong> jika Anda membutuhkan hasil obfuskasi yang identik dan dapat direproduksi antar build.
            </li>
            <li>
              Selalu simpan salinan kode sumber asli (<code className="font-mono">.lua</code>) sebelum melakukan obfuscate karena proses rename dan enkripsi tidak dimaksudkan untuk dikembalikan ke format awal.
            </li>
          </ul>
        </section>
      </div>
    </main>
  );
}
