import { useCallback, useEffect, useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { ChevronDown, ChevronRight, Filter, LandPlot, MapPin, Plus, Trees, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { EditedLink, Field, KeteranganEdit, Modal, RiwayatDialog, Table, rapikanKeterangan, validasiKeterangan } from '@/components/data-form';
import { Shell, StatCard } from '@/components/shell';

export const Route = createFileRoute('/lokasi')({
  component: RouteComponent,
});

type Tanaman = {
  nama: string;
  luas: string;
  jumlahPohon: string;
};

type Perubahan = {
  field: string;
  sebelum: string;
  sesudah: string;
};

type Riwayat = {
  waktu: string;
  keterangan?: string;
  perubahan: Perubahan[];
};

type Lokasi = {
  id: string;
  nama: string;
  alamat: string;
  luas: number;
  satuan: 'hektare' | 'm²';
  tanaman: Tanaman[];
  riwayat?: Riwayat[];
};

/* ------------------------------------------------------------------ */
/* Komoditas                                                           */
/* ------------------------------------------------------------------ */

// Nilai khusus di dropdown komoditas untuk membuka form tambah komoditas
const TAMBAH_BARU = '__tambah_baru__';

// Komoditas bawaan (dipakai kalau tabel komoditas di Supabase belum bisa dibaca)
const KOMODITAS_BAWAAN = ['Cengkeh', 'Kopi', 'Kakao'];

/** Menyamakan nama untuk dibandingkan: "kopi" = "Kopi", "coklat" = "Kakao" */
const samakan = (nama: string) => {
  const n = nama.trim().toLowerCase();
  return n === 'coklat' || n === 'cokelat' ? 'kakao' : n;
};

/** "lada  hitam" -> "Lada Hitam" */
const rapikanNamaKomoditas = (nama: string) =>
  nama
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());

/** Validasi nama komoditas baru. Mengembalikan pesan error atau null. */
function validasiKomoditas(nama: string, daftar: string[]): string | null {
  const n = nama.trim().replace(/\s+/g, ' ');
  const huruf = n.replace(/ /g, '');
  if (n === '') return 'Nama komoditas wajib diisi.';
  if (!/^[A-Za-z ]+$/.test(n)) return 'Nama komoditas hanya boleh berisi huruf.';
  if (huruf.length < 3) return 'Nama komoditas minimal 3 huruf.';
  if (n.length > 30) return 'Nama komoditas maksimal 30 karakter.';
  if (/([A-Za-z])\1\1/i.test(huruf)) return 'Nama tidak boleh berisi huruf berulang seperti "aaa".';
  if (daftar.some((d) => samakan(d) === samakan(n))) return `Komoditas "${rapikanNamaKomoditas(n)}" sudah ada.`;
  return null;
}

/**
 * Menyeragamkan nama tanaman lama yang diketik bebas,
 * mis. "kopi" -> "Kopi", "coklat"/"cokelat" -> "Kakao".
 */
function normalisasiTanaman(nama: string) {
  const n = nama.trim().toLowerCase();
  if (n === 'cengkeh' || n === 'cengke') return 'Cengkeh';
  if (n === 'kopi') return 'Kopi';
  if (n === 'kakao' || n === 'coklat' || n === 'cokelat') return 'Kakao';
  return nama.trim();
}

const angka = (n: number) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(n);

const konversiKeM2 = (nilai: number, unit: 'hektare' | 'm²') => (unit === 'hektare' ? nilai * 10000 : nilai);

const formatLuas = (nilai: number, unit: string) => `${angka(nilai)} ${unit}`;

// Luas lahan kebun minimal 500 m² (= 0,05 ha)
const MIN_LUAS_M2 = 500;

function RouteComponent() {
  const [lokasi, setLokasi] = useState<Lokasi[]>([]);
  const [modalTerbuka, setModalTerbuka] = useState(false);
  const [modalLihat, setModalLihat] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [siap, setSiap] = useState(false);

  // Komoditas yang sedang dibuka (null = tampilan 3 kartu komoditas)
  const [komoditasAktif, setKomoditasAktif] = useState<string | null>(null);

  // Daftar komoditas dari tabel `komoditas` di Supabase
  const [komoditasList, setKomoditasList] = useState<string[]>(KOMODITAS_BAWAAN);
  const [modalKomoditas, setModalKomoditas] = useState(false);
  const [errorKomoditas, setErrorKomoditas] = useState<string | undefined>();
  // Baris form lokasi yang meminta tambah komoditas (agar langsung terisi setelah disimpan)
  const [barisTujuanKomoditas, setBarisTujuanKomoditas] = useState<number | null>(null);

  const [alamat, setAlamat] = useState('');
  const [luas, setLuas] = useState('');
  const [satuan, setSatuan] = useState<'hektare' | 'm²'>('hektare');
  const [tanaman, setTanaman] = useState<Tanaman[]>([{ nama: '', luas: '', jumlahPohon: '' }]);
  const [errorKeterangan, setErrorKeterangan] = useState<string | undefined>();
  // true saat form dibuka dari tombol "+ Lahan" (nama lokasi tidak bisa diubah)
  const [lokasiTerkunci, setLokasiTerkunci] = useState(false);
  const [riwayatTerpilih, setRiwayatTerpilih] = useState<Lokasi | null>(null);

  // Mengambil data lokasi langsung dari Supabase
  const loadLokasi = useCallback(async () => {
    try {
      const [{ data: lokasiData, error: lokasiError }, { data: tanamanData, error: tanamanError }, { data: riwayatData, error: riwayatError }] = await Promise.all([
        supabase.from('lokasi_kebun').select('*').order('created_at', { ascending: false }),
        supabase.from('lokasi_tanaman').select('*'),
        supabase.from('riwayat_lokasi').select('*').order('waktu', { ascending: true }),
      ]);

      if (lokasiError) throw lokasiError;
      if (tanamanError) throw tanamanError;
      if (riwayatError) throw riwayatError;

      const hasil: Lokasi[] = (lokasiData ?? []).map((item: any) => ({
        id: item.id,
        nama: item.nama,
        alamat: item.alamat,
        luas: Number(item.luas),
        satuan: item.satuan,
        tanaman: (tanamanData ?? [])
          .filter((t: any) => t.lokasi_id === item.id)
          .map((t: any) => ({
            nama: normalisasiTanaman(t.nama),
            luas: String(t.luas),
            jumlahPohon: String(t.jumlah_pohon ?? 0),
          })),
        riwayat: (riwayatData ?? [])
          .filter((r: any) => r.lokasi_id === item.id)
          .map((r: any) => ({
            waktu: r.waktu,
            keterangan: r.keterangan,
            perubahan: r.perubahan ?? [],
          })),
      }));

      setLokasi(hasil);
      return hasil;
    } catch (error) {
      console.error('Gagal mengambil data lokasi:', error);
      alert(`Gagal mengambil data lokasi: ${error instanceof Error ? error.message : 'Terjadi kesalahan database.'}`);
      return null;
    }
  }, []);

  // Mengambil daftar komoditas dari Supabase
  const loadKomoditas = useCallback(async () => {
    const { data, error } = await supabase.from('komoditas').select('nama').order('nama', { ascending: true });
    if (error) {
      console.error('Gagal mengambil daftar komoditas:', error);
      return;
    }
    // Rapikan huruf besar-kecil dan buang nama ganda (mis. "kopi" & "Kopi")
    const unik = new Map<string, string>();
    for (const k of data ?? []) {
      const nama = rapikanNamaKomoditas(String((k as any).nama));
      if (!unik.has(samakan(nama))) unik.set(samakan(nama), nama);
    }
    if (unik.size) setKomoditasList([...unik.values()]);
  }, []);

  useEffect(() => {
    let aktif = true;
    const initialize = async () => {
      await Promise.all([loadLokasi(), loadKomoditas()]);
      if (aktif) setSiap(true);
    };
    initialize();
    return () => {
      aktif = false;
    };
  }, [loadLokasi, loadKomoditas]);

  /* ---------------------------------------------------------------- */
  /* Form                                                              */
  /* ---------------------------------------------------------------- */

  const resetForm = () => {
    setAlamat('');
    setLuas('');
    setSatuan('hektare');
    setTanaman([{ nama: '', luas: '', jumlahPohon: '' }]);
    setErrorKeterangan(undefined);
    setEditId(null);
    setLokasiTerkunci(false);
  };

  // lokasiInduk diisi saat menekan "+ Lahan" pada sebuah lokasi
  const bukaTambah = (lokasiInduk?: string) => {
    resetForm();
    if (lokasiInduk) {
      setAlamat(lokasiInduk);
      setLokasiTerkunci(true);
    }
    // Kalau sedang membuka komoditas tertentu, tanaman pertama langsung terisi komoditas itu
    if (komoditasAktif) setTanaman([{ nama: komoditasAktif, luas: '', jumlahPohon: '' }]);
    setModalTerbuka(true);
  };

  const isiForm = (item: Lokasi) => {
    setEditId(item.id);
    setAlamat(item.alamat);
    setLuas(String(item.luas));
    setSatuan(item.satuan);
    setTanaman(item.tanaman.map((t) => ({ ...t })));
    setErrorKeterangan(undefined);
  };

  const bukaEdit = (item: Lokasi) => {
    isiForm(item);
    setModalTerbuka(true);
  };

  const bukaLihat = (item: Lokasi) => {
    isiForm(item);
    setModalLihat(true);
  };

  const tutupLihat = () => {
    setModalLihat(false);
    resetForm();
  };

  const tambahTanaman = () => setTanaman((prev) => [...prev, { nama: '', luas: '', jumlahPohon: '' }]);
  const hapusTanaman = (index: number) => setTanaman((prev) => prev.filter((_, i) => i !== index));
  const ubahTanaman = (index: number, field: keyof Tanaman, value: string) =>
    setTanaman((prev) => prev.map((item, i) => (i === index ? { ...item, [field]: value } : item)));

  // Komoditas yang sudah dipilih di baris lain (agar tidak dobel dalam satu lokasi)
  const sudahDipilih = (index: number) => tanaman.filter((_, i) => i !== index).map((t) => t.nama);

  // Menyimpan data lokasi ke Supabase
  const simpanLokasi = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);

    const daftarTanaman = tanaman.filter((item) => item.nama.trim() && item.luas.trim() && item.jumlahPohon.trim() !== '');

    if (!alamat.trim() || !luas || daftarTanaman.length === 0) {
      alert('Lengkapi lokasi, luas lahan, dan minimal satu komoditas.');
      return;
    }

    const luasTotal = Number(luas);
    if (!Number.isFinite(luasTotal) || konversiKeM2(luasTotal, satuan) < MIN_LUAS_M2) {
      alert('Luas lahan minimal 500 m² (0,05 ha).');
      return;
    }

    if (new Set(daftarTanaman.map((t) => t.nama)).size !== daftarTanaman.length) {
      alert('Setiap komoditas hanya boleh dipilih satu kali dalam satu lokasi.');
      return;
    }

    if (daftarTanaman.some((item) => !Number.isFinite(Number(item.luas)) || Number(item.luas) <= 0)) {
      alert('Luas setiap tanaman harus lebih dari 0.');
      return;
    }

    if (daftarTanaman.some((item) => !Number.isInteger(Number(item.jumlahPohon)) || Number(item.jumlahPohon) < 1)) {
      alert('Jumlah pohon harus bilangan bulat dan minimal 1.');
      return;
    }

    const luasTanaman = daftarTanaman.reduce((total, item) => total + Number(item.luas), 0);
    if (konversiKeM2(luasTanaman, satuan) > konversiKeM2(luasTotal, satuan)) {
      alert('Total luas tanaman tidak boleh melebihi luas kebun.');
      return;
    }

    // Nama kebun tidak diisi lagi; lokasi dipakai sebagai nama agar database tetap valid
    // dan dropdown "Lokasi Kebun" di halaman Panen tetap menampilkan teks yang jelas
    const lokasiBersih = alamat.trim().replace(/\s+/g, ' ');
    const dataBaru: Lokasi = {
      id: editId ?? '',
      nama: lokasiBersih,
      alamat: lokasiBersih,
      luas: luasTotal,
      satuan,
      tanaman: daftarTanaman.map((item) => ({ nama: item.nama, luas: item.luas, jumlahPohon: item.jumlahPohon })),
    };

    try {
      if (editId) {
        const dataLama = lokasi.find((item) => item.id === editId);
        if (!dataLama) return;

        // Keterangan edit: hanya huruf, minimal 5 huruf (sama seperti halaman lain)
        const keterangan = String(form.get('keterangan') ?? '');
        const errKet = validasiKeterangan(keterangan);
        setErrorKeterangan(errKet ?? undefined);
        if (errKet) return;

        const perubahan: Perubahan[] = [];
        const tambahPerubahan = (field: string, sebelum: string, sesudah: string) => {
          if (sebelum !== sesudah) perubahan.push({ field, sebelum, sesudah });
        };

        tambahPerubahan('Lokasi', dataLama.alamat, dataBaru.alamat);
        tambahPerubahan('Luas Lahan', formatLuas(dataLama.luas, dataLama.satuan), formatLuas(dataBaru.luas, dataBaru.satuan));
        tambahPerubahan(
          'Jenis Tanaman',
          dataLama.tanaman.map((t) => `${t.nama} (${t.luas} ${dataLama.satuan}, ${t.jumlahPohon} pohon)`).join(', '),
          dataBaru.tanaman.map((t) => `${t.nama} (${t.luas} ${dataBaru.satuan}, ${t.jumlahPohon} pohon)`).join(', '),
        );

        if (perubahan.length === 0) {
          alert('Tidak ada perubahan data yang disimpan.');
          return;
        }

        const { error: lokasiError } = await supabase
          .from('lokasi_kebun')
          .update({ nama: dataBaru.nama, alamat: dataBaru.alamat, luas: dataBaru.luas, satuan: dataBaru.satuan, updated_at: new Date().toISOString() })
          .eq('id', editId);
        if (lokasiError) throw lokasiError;

        const { error: hapusTanamanError } = await supabase.from('lokasi_tanaman').delete().eq('lokasi_id', editId);
        if (hapusTanamanError) throw hapusTanamanError;

        const { error: tanamanError } = await supabase.from('lokasi_tanaman').insert(
          dataBaru.tanaman.map((t) => ({ lokasi_id: editId, nama: t.nama, luas: Number(t.luas), jumlah_pohon: Number(t.jumlahPohon) })),
        );
        if (tanamanError) throw tanamanError;

        const { error: riwayatError } = await supabase.from('riwayat_lokasi').insert({
          lokasi_id: editId,
          waktu: new Date().toISOString(),
          keterangan: rapikanKeterangan(keterangan),
          perubahan,
        });
        if (riwayatError) throw riwayatError;
      } else {
        const { data: lokasiTersimpan, error: lokasiError } = await supabase
          .from('lokasi_kebun')
          .insert({ nama: dataBaru.nama, alamat: dataBaru.alamat, luas: dataBaru.luas, satuan: dataBaru.satuan })
          .select('id')
          .single();
        if (lokasiError) throw lokasiError;
        if (!lokasiTersimpan?.id) throw new Error('ID lokasi tidak berhasil diperoleh dari Supabase.');

        const { error: tanamanError } = await supabase.from('lokasi_tanaman').insert(
          dataBaru.tanaman.map((t) => ({ lokasi_id: lokasiTersimpan.id, nama: t.nama, luas: Number(t.luas), jumlah_pohon: Number(t.jumlahPohon) })),
        );

        if (tanamanError) {
          // Batalkan lokasi kalau tanaman gagal disimpan
          const { error: rollbackError } = await supabase.from('lokasi_kebun').delete().eq('id', lokasiTersimpan.id);
          if (rollbackError) console.error('Gagal membatalkan lokasi setelah penyimpanan tanaman gagal:', rollbackError);
          throw tanamanError;
        }
      }

      await loadLokasi();
      setModalTerbuka(false);
      resetForm();
    } catch (error) {
      console.error('Gagal menyimpan lokasi:', error);
      alert(`Gagal menyimpan lokasi: ${error instanceof Error ? error.message : 'Terjadi kesalahan database.'}`);
    }
  };

  // Menghapus lokasi dari Supabase
  const hapusLokasi = async (item: Lokasi) => {
    const lainnya = item.tanaman.map((t) => t.nama).filter((n) => n !== komoditasAktif);
    const pesan = lainnya.length
      ? `Lokasi "${item.alamat}" juga berisi ${lainnya.join(', ')}. Menghapus akan menghapus seluruh lokasi beserta semua tanamannya. Lanjutkan?`
      : `Apakah kamu yakin ingin menghapus lokasi "${item.alamat}"?`;
    if (!confirm(pesan)) return;

    try {
      const { error } = await supabase.from('lokasi_kebun').delete().eq('id', item.id);
      if (error) throw error;
      setLokasi((prev) => prev.filter((l) => l.id !== item.id));
      if (riwayatTerpilih?.id === item.id) setRiwayatTerpilih(null);
    } catch (error) {
      console.error('Gagal menghapus lokasi:', error);
      alert(`Gagal menghapus lokasi: ${error instanceof Error ? error.message : 'Terjadi kesalahan database.'}`);
    }
  };

  /* ---------------------------------------------------------------- */
  /* Ringkasan per komoditas                                           */
  /* ---------------------------------------------------------------- */

  // Luas sebuah tanaman dalam hektare (lokasi bisa memakai ha atau m²)
  const luasHa = (l: Lokasi, t: Tanaman) => konversiKeM2(Number(t.luas || 0), l.satuan) / 10000;

  const ringkasan = (komoditas: string) => {
    const baris = lokasi.flatMap((l) => l.tanaman.filter((t) => samakan(t.nama) === samakan(komoditas)).map((t) => ({ lokasi: l, tanaman: t })));
    return {
      baris,
      jumlahLokasi: baris.length,
      luas: baris.reduce((s, b) => s + luasHa(b.lokasi, b.tanaman), 0),
      pohon: baris.reduce((s, b) => s + Number(b.tanaman.jumlahPohon || 0), 0),
    };
  };

  const totalLuasHa = lokasi.reduce((s, l) => s + konversiKeM2(l.luas, l.satuan), 0) / 10000;
  const totalPohon = lokasi.reduce((s, l) => s + l.tanaman.reduce((sub, t) => sub + Number(t.jumlahPohon || 0), 0), 0);

  // Ringkasan sesuai filter: semua komoditas atau satu komoditas saja
  const ringkasanAktif = komoditasAktif ? ringkasan(komoditasAktif) : null;
  const statPohon = ringkasanAktif ? ringkasanAktif.pohon : totalPohon;
  const statLuas = ringkasanAktif ? ringkasanAktif.luas : totalLuasHa;

  /*
   * Lokasi dikelompokkan berdasarkan nama (huruf besar-kecil diabaikan):
   *   Purworejo (induk)
   *     ├ Lahan 1 · Kakao
   *     └ Lahan 2 · Cengkeh
   * Kalau difilter komoditas, hanya lahan yang punya komoditas itu yang ikut,
   * dan luas & pohon dihitung khusus komoditas tersebut.
   */
  const grupLokasi = (() => {
    const grup = new Map<string, { nama: string; jumlah: number; lahan: { lokasi: Lokasi; nomor: number; luasM2: number; luasLabel: string; pohon: number; komoditas: string[] }[] }>();

    // Urutkan dari yang paling lama dibuat agar penomoran "Lahan 1, 2, ..." tetap
    const urut = [...lokasi].reverse();
    for (const l of urut) {
      const kunci = l.alamat.trim().toLowerCase();
      if (!grup.has(kunci)) grup.set(kunci, { nama: rapikanNamaKomoditas(l.alamat), jumlah: 0, lahan: [] });
      const g = grup.get(kunci)!;
      // Nomor tetap dihitung walau lahan tidak tampil karena filter, supaya "Lahan 2" tidak berubah jadi "Lahan 1"
      const nomor = ++g.jumlah;

      if (!komoditasAktif) {
        g.lahan.push({
          lokasi: l,
          nomor,
          luasM2: konversiKeM2(l.luas, l.satuan),
          luasLabel: formatLuas(l.luas, l.satuan),
          pohon: l.tanaman.reduce((s, t) => s + Number(t.jumlahPohon || 0), 0),
          komoditas: l.tanaman.map((t) => t.nama),
        });
      } else {
        const t = l.tanaman.find((x) => samakan(x.nama) === samakan(komoditasAktif));
        if (t) {
          g.lahan.push({
            lokasi: l,
            nomor,
            luasM2: konversiKeM2(Number(t.luas), l.satuan),
            luasLabel: formatLuas(Number(t.luas), l.satuan),
            pohon: Number(t.jumlahPohon || 0),
            komoditas: [t.nama],
          });
        }
      }
    }

    return [...grup.entries()]
      .map(([kunci, g]) => {
        const lahan = g.lahan;
        return {
          kunci,
          nama: g.nama,
          lahan,
          luasM2: lahan.reduce((s, x) => s + x.luasM2, 0),
          pohon: lahan.reduce((s, x) => s + x.pohon, 0),
          komoditas: [...new Set(lahan.flatMap((x) => x.komoditas))],
        };
      })
      .filter((g) => g.lahan.length > 0)
      .sort((a, b) => a.nama.localeCompare(b.nama));
  })();

  const statLokasi = grupLokasi.length;

  // Lokasi induk yang sedang dibuka sub-nya
  const [terbuka, setTerbuka] = useState<Set<string>>(new Set());
  const toggleGrup = (kunci: string) =>
    setTerbuka((prev) => {
      const baru = new Set(prev);
      if (baru.has(kunci)) baru.delete(kunci);
      else baru.add(kunci);
      return baru;
    });

  // Luas total ditampilkan dalam m² kalau < 1 ha, selain itu dalam ha
  const formatLuasM2 = (m2: number) => (m2 < 10000 ? `${angka(m2)} m²` : `${angka(m2 / 10000)} ha`);

  // Nama lokasi yang sudah ada, untuk saran saat mengetik di form
  const daftarNamaLokasi = [...new Set(lokasi.map((l) => rapikanNamaKomoditas(l.alamat)))].sort();

  // Menyimpan komoditas baru ke tabel `komoditas` di Supabase
  const simpanKomoditas = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const input = String(new FormData(e.currentTarget).get('namaKomoditas') ?? '');
    const err = validasiKomoditas(input, komoditasList);
    setErrorKomoditas(err ?? undefined);
    if (err) return;

    const nama = rapikanNamaKomoditas(input);
    const { error } = await supabase.from('komoditas').insert({ nama });
    if (error) {
      console.error('Gagal menambah komoditas:', error);
      alert(`Gagal menambah komoditas: ${error.message}`);
      return;
    }

    await loadKomoditas();
    // Komoditas baru langsung dipilih di baris form yang meminta
    if (barisTujuanKomoditas != null) ubahTanaman(barisTujuanKomoditas, 'nama', nama);
    setBarisTujuanKomoditas(null);
    setModalKomoditas(false);
  };

  // Dropdown filter komoditas (dipakai di kanan atas untuk desktop, dan di bawah statistik untuk HP)
  const filterKomoditas = (cls: string) => (
    <div className={`relative ${cls}`}>
      <Filter className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-primary" />
      <select
        aria-label="Filter komoditas"
        value={komoditasAktif ?? 'Semua'}
        onChange={(e) => setKomoditasAktif(e.target.value === 'Semua' ? null : e.target.value)}
        className="h-8 w-full cursor-pointer appearance-none rounded-lg border border-border bg-card pr-6 pl-8 text-[11px] font-medium text-foreground outline-none focus:border-ring sm:h-10 sm:text-sm"
      >
        <option value="Semua">Semua komoditas</option>
        {komoditasList.map((k) => (
          <option key={k} value={k}>
            {k}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
    </div>
  );

  // Kanan atas: filter (khusus desktop) + tombol Tambah Lokasi
  const aksiAtas = (
    <>
      {filterKomoditas('mr-2 hidden w-48 align-middle sm:inline-block')}
      <button type="button" onClick={() => bukaTambah()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 align-middle text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90">
        <Plus className="h-4 w-4" /> Tambah Lokasi
      </button>
    </>
  );

  const clsInput =
    'mt-0.5 h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus:border-ring sm:mt-1.5 sm:h-auto sm:rounded-lg sm:px-3 sm:py-2 sm:text-sm';
  const clsBaca = 'mt-0.5 h-8 w-full min-w-0 rounded-md border border-input bg-secondary px-2 text-xs text-foreground outline-none sm:mt-1 sm:text-sm';

  return (
    <Shell title="Lokasi Perkebunan" heading="Lokasi Kebun" subtitle="Kelola lokasi kebun, luas lahan, dan jumlah pohon per komoditas." action={aksiAtas}>
      {!siap ? (
        <div className="rounded-xl border border-border bg-card px-4 py-12 text-center text-sm text-muted-foreground">Memuat data lokasi...</div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-1.5 sm:gap-4">
            <StatCard label={komoditasAktif ? `Lokasi ${komoditasAktif}` : 'Total Lokasi'} value={String(statLokasi)} icon={MapPin} />
            <StatCard label={komoditasAktif ? `Pohon ${komoditasAktif}` : 'Total Pohon'} value={angka(statPohon)} icon={Trees} />
            <StatCard label={komoditasAktif ? `Luas ${komoditasAktif}` : 'Total Luas Lahan'} value={`${angka(statLuas)} ha`} icon={LandPlot} />
          </div>

          {/* Di HP filter ditaruh di sini supaya header tidak sempit */}
          {filterKomoditas('mt-2 sm:hidden')}

          <div className="mt-3 sm:mt-6">
            <Table head={['Lokasi', 'Luas Lahan', 'Total Pohon', 'Aksi']}>
              {grupLokasi.map((g) => {
                const buka = terbuka.has(g.kunci);
                return [
                  /* ----- Baris induk: nama lokasi + ringkasan ----- */
                  <tr key={g.kunci} onClick={() => toggleGrup(g.kunci)} className="cursor-pointer border-b border-border bg-secondary/30 hover:bg-secondary/60">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2">
                        <ChevronRight className={`h-4 w-4 shrink-0 text-primary transition-transform ${buka ? 'rotate-90' : ''}`} />
                        <div className="min-w-0">
                          <p className="max-w-64 truncate font-bold text-foreground">{g.nama}</p>
                          <p className="text-[10px] font-normal text-muted-foreground sm:text-xs">
                            {g.lahan.length} lahan · {g.komoditas.join(', ')}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3 font-semibold text-foreground">{formatLuasM2(g.luasM2)}</td>
                    <td className="px-5 py-3 font-semibold text-foreground">{angka(g.pohon)} pohon</td>
                    <td className="px-5 py-3">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          bukaTambah(g.nama);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-primary/40 px-2 py-1 text-xs font-semibold text-primary hover:bg-accent"
                      >
                        <Plus className="h-3 w-3" /> Lahan
                      </button>
                    </td>
                  </tr>,

                  /* ----- Sub: lahan-lahan di lokasi ini ----- */
                  ...(buka
                    ? g.lahan.map((x, i) => (
                        <tr key={x.lokasi.id} className="border-b border-border">
                          <td className="py-2.5 pr-5 pl-11">
                            {/* Satu baris ringkas: "└ Lahan 1 · Cengkeh" (menjorok ke dalam sebagai sub) */}
                            <p className="pl-5 text-[11px] font-medium whitespace-nowrap text-foreground sm:pl-0 sm:text-sm">
                              <span className="text-muted-foreground">{i === g.lahan.length - 1 ? '└' : '├'} </span>
                              Lahan {x.nomor}
                              <span className="font-normal text-muted-foreground"> · {x.komoditas.join(', ')}</span>
                            </p>
                          </td>
                          <td className="px-5 py-2.5 text-foreground">{x.luasLabel}</td>
                          <td className="px-5 py-2.5 text-foreground">{angka(x.pohon)} pohon</td>
                          <td className="px-5 py-2.5">
                            <div className="flex items-center gap-2.5 text-xs font-semibold sm:gap-3">
                              <button type="button" onClick={() => bukaLihat(x.lokasi)} className="text-muted-foreground hover:underline">
                                Lihat
                              </button>
                              <button type="button" onClick={() => bukaEdit(x.lokasi)} className="text-primary hover:underline">
                                Edit
                              </button>
                              <button type="button" onClick={() => hapusLokasi(x.lokasi)} className="text-destructive hover:underline">
                                Hapus
                              </button>
                              <EditedLink riwayat={x.lokasi.riwayat} onClick={() => setRiwayatTerpilih(x.lokasi)} />
                            </div>
                          </td>
                        </tr>
                      ))
                    : []),
                ];
              })}
              {grupLokasi.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-5 py-10 text-center text-sm text-muted-foreground">
                    {lokasi.length === 0 ? 'Belum ada lokasi kebun.' : `Belum ada lokasi kebun untuk ${komoditasAktif}.`}
                  </td>
                </tr>
              )}
            </Table>
          </div>
        </>
      )}

      {/* ============ Form tambah & edit lokasi ============ */}
      <Modal
        open={modalTerbuka}
        title={editId ? 'Edit Lahan' : lokasiTerkunci ? `Tambah Lahan di ${alamat}` : 'Tambah Lokasi Kebun'}
        onClose={() => {
          setModalTerbuka(false);
          resetForm();
        }}
        onSubmit={simpanLokasi}
      >
        <label className="col-span-full block text-[10px] font-medium text-foreground sm:text-sm">
          Lokasi
          {lokasiTerkunci ? (
            /* Dari tombol "+ Lahan": lokasi sudah ditentukan dan tidak bisa diubah */
            <>
              <input value={alamat} readOnly tabIndex={-1} className={`${clsBaca} cursor-not-allowed font-semibold`} />
              <span className="mt-0.5 block text-[10px] font-normal text-muted-foreground sm:text-xs">Lahan baru akan ditambahkan ke lokasi {alamat}.</span>
            </>
          ) : (
            <>
              <input
                value={alamat}
                onChange={(e) => setAlamat(e.target.value)}
                placeholder="Contoh: Purworejo"
                list="daftar-lokasi"
                maxLength={100}
                required
                className={clsInput}
              />
              {/* Saran lokasi yang sudah ada, supaya lahan baru masuk ke lokasi yang sama */}
              <datalist id="daftar-lokasi">
                {daftarNamaLokasi.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
              <span className="mt-0.5 block text-[10px] font-normal text-muted-foreground sm:text-xs">Pilih lokasi yang sudah ada untuk menambah lahan di dalamnya, atau ketik lokasi baru.</span>
            </>
          )}
        </label>

        <label className="block text-[10px] font-medium text-foreground sm:text-sm">
          Luas Lahan
          <input
            type="number"
            min={satuan === 'hektare' ? MIN_LUAS_M2 / 10000 : MIN_LUAS_M2}
            step="any"
            value={luas}
            onChange={(e) => setLuas(e.target.value)}
            onKeyDown={(e) => ['-', '+', 'e', 'E'].includes(e.key) && e.preventDefault()}
            placeholder={satuan === 'hektare' ? 'Minimal 0,05' : 'Minimal 500'}
            required
            className={luas !== '' && konversiKeM2(Number(luas), satuan) < MIN_LUAS_M2 ? clsInput.replace('border-input', 'border-destructive') : clsInput}
          />
          {luas !== '' && konversiKeM2(Number(luas), satuan) < MIN_LUAS_M2 ? (
            <span className="mt-0.5 block text-[10px] font-medium text-destructive sm:text-xs">Luas lahan minimal 500 m² (0,05 ha).</span>
          ) : (
            <span className="mt-0.5 block text-[10px] font-normal text-muted-foreground sm:text-xs">Minimal 500 m² (0,05 ha)</span>
          )}
        </label>

        <label className="block text-[10px] font-medium text-foreground sm:text-sm">
          Satuan Luas
          <select value={satuan} onChange={(e) => setSatuan(e.target.value as 'hektare' | 'm²')} className={clsInput}>
            <option value="hektare">Hektare (ha)</option>
            <option value="m²">Meter persegi (m²)</option>
          </select>
        </label>

        <div className="col-span-full border-t border-border pt-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold text-foreground sm:text-sm">Komoditas di Lokasi Ini</h4>
              <p className="mt-0.5 text-[10px] text-muted-foreground sm:text-xs">Isi luas dan jumlah pohon untuk tiap komoditas.</p>
            </div>
            <button
              type="button"
              onClick={tambahTanaman}
              disabled={tanaman.length >= komoditasList.length}
              className="flex shrink-0 items-center gap-1 rounded-md border border-border px-2 py-1.5 text-[10px] font-semibold text-primary hover:bg-secondary disabled:opacity-40 sm:text-xs"
            >
              <Plus className="h-3 w-3" /> Komoditas
            </button>
          </div>

          <div className="mt-3 space-y-2">
            {tanaman.map((item, index) => (
              <div key={index} className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-1.5 sm:gap-2">
                <label className="min-w-0 text-[10px] font-medium text-foreground sm:text-xs">
                  Komoditas
                  <select
                    value={item.nama}
                    onChange={(e) => {
                      if (e.target.value === TAMBAH_BARU) {
                        // Buka form tambah komoditas; pilihan di baris ini tidak berubah dulu
                        setBarisTujuanKomoditas(index);
                        setErrorKomoditas(undefined);
                        setModalKomoditas(true);
                        return;
                      }
                      ubahTanaman(index, 'nama', e.target.value);
                    }}
                    required
                    className="mt-1 h-8 w-full min-w-0 rounded-md border border-input bg-background px-1.5 text-xs text-foreground outline-none focus:border-ring"
                  >
                    <option value="" disabled>
                      Pilih
                    </option>
                    <option value={TAMBAH_BARU}>＋ Tambah komoditas baru</option>
                    {/* Data lama dengan nama di luar daftar tetap ditampilkan */}
                    {item.nama && !komoditasList.some((k) => samakan(k) === samakan(item.nama)) && <option value={item.nama}>{item.nama}</option>}
                    {komoditasList.map((k) => (
                      <option key={k} value={k} disabled={sudahDipilih(index).includes(k)}>
                        {k}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="min-w-0 text-[10px] font-medium text-foreground sm:text-xs">
                  Luas ({satuan === 'hektare' ? 'ha' : 'm²'})
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    value={item.luas}
                    onChange={(e) => ubahTanaman(index, 'luas', e.target.value)}
                    placeholder="Mis. 1"
                    required
                    className="mt-1 h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus:border-ring"
                  />
                </label>

                <label className="min-w-0 text-[10px] font-medium text-foreground sm:text-xs">
                  Jumlah Pohon
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={item.jumlahPohon}
                    onChange={(e) => ubahTanaman(index, 'jumlahPohon', e.target.value)}
                    placeholder="Mis. 100"
                    required
                    className="mt-1 h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus:border-ring"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => hapusTanaman(index)}
                  disabled={tanaman.length === 1}
                  aria-label="Hapus komoditas"
                  className="mb-1 rounded-md p-1 text-destructive hover:bg-secondary disabled:opacity-30"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          <p className="mt-2 text-[10px] text-muted-foreground sm:text-xs">Total luas seluruh komoditas tidak boleh melebihi luas lahan kebun.</p>
        </div>

        {editId && <KeteranganEdit validasiBrowser={false} error={errorKeterangan} onChange={() => setErrorKeterangan(undefined)} />}
      </Modal>

      {/* ============ Lihat detail lokasi (hanya baca) ============ */}
      {modalLihat && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-foreground/40 sm:items-center sm:p-4">
          <div className="flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-2xl border border-border bg-card shadow-lg sm:max-h-[90vh] sm:rounded-xl">
            <div className="flex items-center justify-between border-b border-border px-3 py-2 sm:px-6 sm:py-4">
              <h3 className="text-[13px] font-bold text-foreground sm:text-lg">Detail Lokasi Kebun</h3>
              <button type="button" onClick={tutupLihat} aria-label="Tutup" className="rounded-md p-1 text-muted-foreground hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-2 gap-x-2 gap-y-2 overflow-y-auto px-3 py-2 sm:gap-4 sm:px-6 sm:py-5">
              <label className="col-span-full block text-[10px] font-medium text-foreground sm:text-sm">
                Lokasi
                <input value={alamat} readOnly className={clsBaca} />
              </label>
              <label className="block text-[10px] font-medium text-foreground sm:text-sm">
                Luas Lahan
                <input value={luas} readOnly className={clsBaca} />
              </label>
              <label className="block text-[10px] font-medium text-foreground sm:text-sm">
                Satuan Luas
                <input value={satuan === 'hektare' ? 'Hektare (ha)' : 'Meter persegi (m²)'} readOnly className={clsBaca} />
              </label>

              <div className="col-span-full border-t border-border pt-3">
                <h4 className="text-xs font-bold text-foreground sm:text-sm">Komoditas</h4>
                <div className="mt-2 space-y-2">
                  {tanaman.map((item, index) => (
                    <div key={index} className="grid grid-cols-3 gap-1.5 sm:gap-2">
                      <label className="min-w-0 text-[10px] font-medium text-foreground sm:text-xs">
                        Komoditas
                        <input value={item.nama} readOnly className={clsBaca} />
                      </label>
                      <label className="min-w-0 text-[10px] font-medium text-foreground sm:text-xs">
                        Luas ({satuan === 'hektare' ? 'ha' : 'm²'})
                        <input value={item.luas} readOnly className={clsBaca} />
                      </label>
                      <label className="min-w-0 text-[10px] font-medium text-foreground sm:text-xs">
                        Jumlah Pohon
                        <input value={item.jumlahPohon} readOnly className={clsBaca} />
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end border-t border-border px-3 py-2 sm:px-6 sm:py-4">
              <button type="button" onClick={tutupLihat} className="rounded-lg border border-border px-4 py-1.5 text-xs font-semibold text-foreground hover:bg-secondary sm:py-2 sm:text-sm">
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============ Form tambah komoditas ============ */}
      <Modal
        open={modalKomoditas}
        title="Tambah Komoditas"
        onClose={() => {
          setModalKomoditas(false);
          setBarisTujuanKomoditas(null);
        }}
        onSubmit={simpanKomoditas}
      >
        <Field
          label="Nama Komoditas"
          name="namaKomoditas"
          full
          required={false}
          placeholder="Contoh: Lada"
          error={errorKomoditas}
          onChange={() => setErrorKomoditas(undefined)}
        />
        <p className="col-span-full -mt-1 text-[10px] text-muted-foreground sm:text-xs">
          Komoditas baru bisa dipilih di form lokasi dan di filter komoditas. Sudah ada: {komoditasList.join(', ')}.
        </p>
      </Modal>

      {riwayatTerpilih && <RiwayatDialog subtitle={riwayatTerpilih.alamat} riwayat={riwayatTerpilih.riwayat ?? []} onClose={() => setRiwayatTerpilih(null)} />}
    </Shell>
  );
}