import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { BarChart3, ClipboardList, Coins, Plus } from 'lucide-react';
import { Badge, Shell, StatCard } from '@/components/shell';
import {
  EditedLink,
  FILTER_WAKTU_AWAL,
  Field,
  FilterBar,
  KeteranganEdit,
  Modal,
  RiwayatDialog,
  RowActions,
  Table,
  rapikanKeterangan,
  saringWaktu,
  validasiKeterangan,
  type FilterWaktu,
} from '@/components/data-form';
import { rupiah, useCollection, type Laporan, type Riwayat } from '@/lib/store';

export const Route = createFileRoute('/laporan')({
  head: () => ({
    meta: [
      { title: 'Laporan Karyawan — Perkebunan' },
      { name: 'description', content: 'Kelola laporan hasil kerja dan gaji karyawan kebun.' },
      { property: 'og:title', content: 'Laporan Karyawan — Perkebunan' },
      { property: 'og:description', content: 'Kelola laporan hasil kerja dan gaji karyawan kebun.' },
    ],
  }),
  component: LaporanPage,
});

// Kategori dua tingkat: kegiatan -> komoditas
const KEGIATAN = ['Panen', 'Pascapanen'];
const KOMODITAS = ['Cengkeh', 'Kopi', 'Kakao'];


/**
 * Kategori disimpan di satu kolom database dengan format "Panen - Cengkeh".
 * Data lama juga dibaca: "Cengkeh" -> Panen - Cengkeh, "Pascapanen" -> Pascapanen (tanpa komoditas).
 */
function bacaKategori(kategori?: string): { kegiatan: string; komoditas: string } {
  const k = (kategori ?? '').trim();
  if (!k) return { kegiatan: 'Panen', komoditas: 'Cengkeh' };
  if (k.includes(' - ')) {
    const [kegiatan = '', komoditas = ''] = k.split(' - ');
    return { kegiatan, komoditas };
  }
  if (KOMODITAS.includes(k)) return { kegiatan: 'Panen', komoditas: k };
  return { kegiatan: k, komoditas: '' };
}

const gabungKategori = (kegiatan: string, komoditas: string) => (komoditas ? `${kegiatan} - ${komoditas}` : kegiatan);

// Format kg, mis. 12 -> "12 kg", 12.5 -> "12,5 kg"
const kg = (n: number) => `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(n)} kg`;

const LABEL: Record<string, string> = {
  kategori: 'Kategori',
  tanggal: 'Tanggal',
  nama: 'Nama Karyawan',
  jumlahHasil: 'Jumlah Panen (kg)',
  upah: 'Upah/kg',
};

type ErrorLaporan = Partial<Record<'nama' | 'jumlahHasil' | 'upah' | 'keterangan', string>>;

/** Merapikan nama: hapus spasi berlebih (mis. "  budi   santoso " -> "budi santoso") */
const rapikanNama = (nama: string) => nama.trim().replace(/\s+/g, ' ');

// Aturan validasi input laporan karyawan
function validasiLaporan(namaMentah: string, jumlahHasil: string, upah: string): ErrorLaporan {
  const err: ErrorLaporan = {};

  // Nama: hanya huruf (boleh spasi, titik, dan petik untuk nama seperti "M. Rizki" atau "Ma'ruf")
  const nama = rapikanNama(namaMentah);
  const jumlahHuruf = nama.replace(/[^A-Za-z]/g, '').length;
  if (nama === '') err.nama = 'Nama karyawan wajib diisi.';
  else if (!/^[A-Za-z][A-Za-z .']*$/.test(nama)) err.nama = 'Nama hanya boleh berisi huruf, tanpa angka atau simbol.';
  else if (jumlahHuruf < 3) err.nama = 'Nama minimal 3 huruf.';
  else if (/([A-Za-z])\1\1/i.test(nama)) err.nama = 'Nama tidak boleh berisi huruf berulang seperti "aaa".';
  else if (nama.length > 50) err.nama = 'Nama maksimal 50 karakter.';

  // Jumlah panen (kg): boleh desimal, harus > 0
  const hasil = Number(jumlahHasil);
  if (jumlahHasil.trim() === '') err.jumlahHasil = 'Jumlah panen wajib diisi.';
  else if (!Number.isFinite(hasil)) err.jumlahHasil = 'Jumlah panen harus berupa angka.';
  else if (hasil <= 0) err.jumlahHasil = 'Jumlah panen harus lebih dari 0 kg.';

  // Upah (Rp): bilangan bulat, harus > 0
  const nilaiUpah = Number(upah);
  if (upah.trim() === '') err.upah = 'Upah wajib diisi.';
  else if (!Number.isFinite(nilaiUpah)) err.upah = 'Upah harus berupa angka.';
  else if (!Number.isInteger(nilaiUpah)) err.upah = 'Upah harus bilangan bulat (tanpa koma).';
  else if (nilaiUpah <= 0) err.upah = 'Upah harus lebih dari Rp 0.';

  return err;
}

function LaporanPage() {
  const { items, add, update, remove } = useCollection<Laporan>('laporan');
  // Filter dua tingkat: kegiatan (Panen/Pascapanen) lalu komoditas (Semua/Cengkeh/Kopi/Kakao)
  const [kegiatanAktif, setKegiatanAktif] = useState('Panen');
  const [komoditasAktif, setKomoditasAktif] = useState('Semua');
  const [waktu, setWaktu] = useState<FilterWaktu>(FILTER_WAKTU_AWAL);
  const [editing, setEditing] = useState<Laporan | null>(null);
  const [open, setOpen] = useState(false);
  const [riwayat, setRiwayat] = useState<Laporan | null>(null);
  const [errors, setErrors] = useState<ErrorLaporan>({});

  // Saring berdasarkan kategori, lalu rentang waktu (hasil diurutkan dari tanggal terbaru)
  const cocokFilter = (i: Laporan) => {
    const { kegiatan, komoditas } = bacaKategori(i.kategori);
    return kegiatan === kegiatanAktif && (komoditasAktif === 'Semua' || komoditas === komoditasAktif);
  };
  const rows = saringWaktu(items.filter(cocokFilter), waktu);

  // Statistik mengikuti data yang sedang ditampilkan (sesuai filter)
  const totalGaji = rows.reduce((s, i) => s + i.jumlahHasil * i.upah, 0);
  const rata = rows.length ? Math.round(rows.reduce((s, i) => s + i.jumlahHasil, 0) / rows.length) : 0;

  const tutupModal = () => {
    setOpen(false);
    setEditing(null);
    setErrors({});
  };

  const bukaModal = (data: Laporan | null) => {
    setEditing(data);
    setErrors({});
    setOpen(true);
  };

  // Hapus pesan error sebuah kolom ketika admin mulai mengetik ulang
  const hapusError = (field: keyof ErrorLaporan) => () => setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);

    // Validasi dulu, jangan simpan kalau masih ada yang salah
    const err = validasiLaporan(String(f.get('nama') ?? ''), String(f.get('jumlahHasil') ?? ''), String(f.get('upah') ?? ''));
    if (editing) {
      const errKet = validasiKeterangan(String(f.get('keterangan') ?? ''));
      if (errKet) err.keterangan = errKet;
    }
    setErrors(err);
    if (Object.keys(err).length > 0) return;

    const data = {
      kategori: gabungKategori(String(f.get('kegiatan')), String(f.get('komoditas'))),
      tanggal: String(f.get('tanggal')),
      nama: rapikanNama(String(f.get('nama'))),
      jumlahHasil: Number(f.get('jumlahHasil')),
      upah: Number(f.get('upah')),
    };

    let success = false;
    if (editing) {
      // Format kategori lama disamakan dulu supaya tidak tercatat sebagai perubahan
      const lama = bacaKategori(editing.kategori);
      const prev = { ...editing, kategori: gabungKategori(lama.kegiatan, lama.komoditas) };
      const perubahan = (Object.keys(LABEL) as (keyof typeof data)[])
        .filter((k) => String(prev[k]) !== String(data[k]))
        .map((k) => ({ field: LABEL[k] ?? k, sebelum: String(prev[k]), sesudah: String(data[k]) }));
      const log: Riwayat[] = [...(editing.riwayat ?? [])];
      const keterangan = rapikanKeterangan(String(f.get('keterangan') ?? ''));
      if (perubahan.length) log.push({ waktu: new Date().toISOString(), keterangan, perubahan });
      success = await update(editing.id, { ...data, riwayat: log });
    } else {
      success = await add({ ...data, riwayat: [] });
    }

    if (!success) return;
    tutupModal();
  };

  return (
    <Shell
      title="Laporan Karyawan"
      heading="Laporan Karyawan"
      subtitle="Kelola laporan hasil kerja dan gaji karyawan"
      action={
        <button
          onClick={() => bukaModal(null)}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
        >
          <Plus className="h-4 w-4" /> Tambah Laporan
        </button>
      }
    >
      <div className="grid grid-cols-3 gap-1.5 sm:gap-4">
        <StatCard label="Total Laporan" value={String(rows.length)} icon={ClipboardList} />
        <StatCard label="Total Gaji" value={rupiah(totalGaji)} icon={Coins} />
        <StatCard label="Rata-rata Panen" value={kg(rata)} icon={BarChart3} />
      </div>

      {/* Tingkat 1: Panen / Pascapanen */}
      <div className="mt-2.5 flex gap-1.5 sm:mt-6 sm:gap-2">
        {KEGIATAN.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setKegiatanAktif(k);
              setKomoditasAktif('Semua');
            }}
            className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors sm:px-5 sm:py-1.5 sm:text-sm ${
              kegiatanAktif === k ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-secondary'
            }`}
          >
            {k}
          </button>
        ))}
      </div>

      {/* Tingkat 2: komoditas di dalam kegiatan yang dipilih */}
      <div className="mt-1.5 flex flex-wrap gap-1 border-l-2 border-primary/30 pl-2 sm:mt-2 sm:gap-2 sm:pl-3">
        {['Semua', ...KOMODITAS].map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setKomoditasAktif(m)}
            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium transition-colors sm:px-4 sm:py-1.5 sm:text-xs ${
              komoditasAktif === m ? 'border-primary bg-accent text-accent-foreground' : 'border-border bg-card text-foreground hover:bg-secondary'
            }`}
          >
            {m}
          </button>
        ))}
      </div>

      <FilterBar tampilKategori={false} waktu={waktu} onWaktu={setWaktu} />

      <Table head={['Kategori', 'Tanggal', 'Nama Karyawan', 'Jumlah Panen', 'Upah/kg', 'Total Gaji', 'Aksi', 'Keterangan']}>
        {rows.map((r) => {
          const kat = bacaKategori(r.kategori);
          return (
          <tr key={r.id} className="border-b border-border last:border-0">
            <td className="px-5 py-3.5">
              {/* Kegiatan (Panen/Pascapanen) dengan sub komoditas di bawahnya */}
              <Badge tone={kat.kegiatan === 'Panen' ? 'green' : 'blue'}>{kat.kegiatan}</Badge>
              <p className="mt-0.5 text-[10px] font-normal text-muted-foreground sm:mt-1 sm:text-xs">{kat.komoditas || "—"}</p>
            </td>
            <td className="px-5 py-3.5 text-muted-foreground">{r.tanggal}</td>
            <td className="px-5 py-3.5 font-medium text-foreground">{r.nama}</td>
            <td className="px-5 py-3.5 text-muted-foreground">{kg(r.jumlahHasil)}</td>
            <td className="px-5 py-3.5 text-muted-foreground">{rupiah(r.upah)}</td>
            <td className="px-5 py-3.5 font-semibold text-foreground">{rupiah(r.jumlahHasil * r.upah)}</td>
            <td className="px-5 py-3.5">
              <RowActions onEdit={() => bukaModal(r)} onDelete={() => remove(r.id)} />
            </td>
            <td className="px-5 py-3.5">
              <EditedLink riwayat={r.riwayat} onClick={() => setRiwayat(r)} />
            </td>
          </tr>
          );
        })}
        {rows.length === 0 && (
          <tr>
            <td colSpan={8} className="px-5 py-10 text-center text-sm text-muted-foreground">
              {items.length === 0 ? 'Belum ada laporan karyawan.' : 'Tidak ada laporan yang sesuai filter.'}
            </td>
          </tr>
        )}
      </Table>

      <Modal open={open} title={editing ? 'Edit Laporan' : 'Tambah Laporan'} onClose={tutupModal} onSubmit={submit}>
        {/* Saat menambah, kegiatan & komoditas mengikuti tab yang sedang dipilih */}
        <Field label="Kegiatan" name="kegiatan" options={KEGIATAN} defaultValue={editing ? bacaKategori(editing.kategori).kegiatan : kegiatanAktif} />
        <Field
          label="Komoditas"
          name="komoditas"
          options={KOMODITAS}
          defaultValue={editing ? bacaKategori(editing.kategori).komoditas || undefined : komoditasAktif !== 'Semua' ? komoditasAktif : undefined}
        />
        <Field label="Tanggal" name="tanggal" type="date" defaultValue={editing?.tanggal} full />
        <Field
          label="Nama Karyawan"
          name="nama"
          full
          required={false}
          placeholder="Contoh: Budi Santoso"
          defaultValue={editing?.nama}
          error={errors.nama}
          onChange={hapusError('nama')}
        />
        <Field
          label="Jumlah Panen (kg)"
          name="jumlahHasil"
          type="number"
          required={false}
          placeholder="Contoh: 12,5"
          defaultValue={editing?.jumlahHasil ?? ''}
          error={errors.jumlahHasil}
          onChange={hapusError('jumlahHasil')}
        />
        <Field
          label="Upah/kg (Rp)"
          name="upah"
          type="number"
          integer
          required={false}
          placeholder="Contoh: 3000"
          defaultValue={editing?.upah ?? ''}
          error={errors.upah}
          onChange={hapusError('upah')}
        />
        {editing && <KeteranganEdit validasiBrowser={false} error={errors.keterangan} onChange={hapusError('keterangan')} />}
      </Modal>

      {riwayat && <RiwayatDialog subtitle={riwayat.nama} riwayat={riwayat.riwayat ?? []} onClose={() => setRiwayat(null)} />}
    </Shell>
  );
}