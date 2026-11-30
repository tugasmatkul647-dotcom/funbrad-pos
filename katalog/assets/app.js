// Katalog pelanggan: memuat kategori dan produk aktif lewat
// REST Supabase (RLS anon hanya membaca data aktif), menyimpan
// keranjang di perangkat, dan mengirim pesanan ke Edge
// Function create-customer-order. Website TIDAK menulis tabel
// pesanan dan TIDAK menghitung total resmi.
(function () {
  var cfg = window.FUNBRAD_CONFIG;
  var params = new URLSearchParams(location.search);
  var tokenMeja = params.get('meja') || '';

  // Keranjang disimpan di perangkat (localStorage) supaya tidak
  // hilang bila halaman dimuat ulang; dibersihkan setelah
  // pesanan berhasil dikirim.
  var kunciKeranjang = 'funbrad_keranjang';
  function muatKeranjang() {
    try {
      var simpan = JSON.parse(
        localStorage.getItem(kunciKeranjang) || '{}');
      if (simpan && typeof simpan === 'object') return simpan;
    } catch (e) { /* penyimpanan tidak tersedia / rusak */ }
    return {};
  }
  function simpanKeranjang() {
    try {
      localStorage.setItem(kunciKeranjang,
        JSON.stringify(state.cart));
    } catch (e) { /* penyimpanan tidak tersedia */ }
  }

  var state = {
    kategori: [],
    produk: [],
    kategoriId: null,
    query: '',
    cart: muatKeranjang() // produk_id -> jumlah
  };

  var el = function (id) { return document.getElementById(id); };
  var rp = new Intl.NumberFormat('id-ID', {
    style: 'currency', currency: 'IDR', maximumFractionDigits: 0
  });

  function showAlert(msg) {
    // Bila bottom sheet keranjang sedang terbuka (HP), pesan
    // tampil di dalam sheet supaya terlihat; kalau tidak,
    // tampil di kotak alert atas halaman seperti biasa.
    if (sheetTerbuka()) {
      var sa = el('sheetAlert');
      sa.textContent = msg;
      sa.classList.remove('hidden');
      el('cartPanel').scrollTop = 0;
      return;
    }
    var box = el('alertBox');
    box.textContent = msg;
    box.classList.remove('hidden');
    if (box.scrollIntoView) {
      box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  // Bottom sheet keranjang (khusus HP): panel naik dari bawah.
  function sheetTerbuka() {
    return el('cartPanel').classList.contains('open');
  }
  function bukaSheet() {
    // Di desktop panel keranjang sudah terlihat di halaman,
    // jadi cukup lompat ke panel; sheet hanya untuk HP.
    if (window.innerWidth >= 720) {
      el('cartPanel').scrollIntoView({
        behavior: 'smooth', block: 'start'
      });
      return;
    }
    el('sheetAlert').classList.add('hidden');
    el('cartPanel').classList.add('open');
    el('sheetBackdrop').classList.remove('hidden');
    document.body.classList.add('sheet-open');
  }
  function tutupSheet() {
    el('cartPanel').classList.remove('open');
    el('sheetBackdrop').classList.add('hidden');
    document.body.classList.remove('sheet-open');
    el('sheetAlert').classList.add('hidden');
  }

  function rest(path) {
    return fetch(cfg.supabaseUrl + '/rest/v1/' + path, {
      headers: {
        apikey: cfg.publishableKey,
        Authorization: 'Bearer ' + cfg.publishableKey
      }
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  // Nama dan logo kedai untuk header. Dibaca tanpa login
  // (kebijakan gerai_baca_publik + GRANT kolom nama/url_logo
  // untuk anon), jadi dipanggil apa pun status token meja.
  // Kalau gagal, header tetap menampilkan "FunBRAD".
  function loadGerai() {
    rest('gerai?select=nama,url_logo&limit=1')
      .then(function (rows) {
        if (!rows || !rows.length) return;
        var g = rows[0];
        if (g.nama) {
          el('namaKedai').textContent = g.nama;
          el('heroNama').textContent = 'Selamat datang di ' + g.nama;
        }
        if (g.url_logo) {
          var img = el('logoKedai');
          img.src = g.url_logo;
          img.classList.remove('hidden');
          var hero = el('heroLogo');
          hero.src = g.url_logo;
          hero.classList.remove('hidden');
        }
      })
      .catch(function () { /* header memakai nama bawaan */ });
  }

  function loadCatalog() {
    if (!tokenMeja || tokenMeja.length < 32) {
      el('infoMeja').textContent = 'QR meja tidak dikenal';
      showAlert('Halaman ini harus dibuka dengan memindai QR di ' +
        'meja kedai. Token meja tidak ditemukan atau tidak sah.');
      el('checkoutBtn').disabled = true;
      return;
    }
    el('infoMeja').textContent = 'Pesanan dari meja kedai';
    Promise.all([
      rest('kategori?select=*&aktif=eq.true' +
           '&order=urutan.asc,nama.asc'),
      rest('produk?select=*&aktif=eq.true&order=nama.asc')
    ]).then(function (res) {
      state.kategori = res[0];
      state.produk = res[1];
      renderCategories();
      renderProducts();
      renderCart();
    }).catch(function () {
      showAlert('Katalog gagal dimuat. Periksa koneksi internet ' +
        'Anda lalu muat ulang halaman ini.');
    });
  }

  function renderCategories() {
    var bar = el('categoryBar');
    bar.innerHTML = '';
    var all = document.createElement('button');
    all.className = 'chip' + (state.kategoriId ? '' : ' active');
    all.textContent = 'Semua';
    all.onclick = function () {
      state.kategoriId = null;
      renderCategories(); renderProducts();
    };
    bar.appendChild(all);
    state.kategori.forEach(function (c) {
      var b = document.createElement('button');
      b.className =
        'chip' + (state.kategoriId === c.id ? ' active' : '');
      b.textContent = c.nama;
      b.onclick = function () {
        state.kategoriId = c.id;
        renderCategories(); renderProducts();
      };
      bar.appendChild(b);
    });
  }

  function renderProducts() {
    var grid = el('productGrid');
    grid.innerHTML = '';
    var shown = state.produk.filter(function (p) {
      var okCat = !state.kategoriId || p.kategori_id === state.kategoriId;
      var okQ = p.nama.toLowerCase()
        .indexOf(state.query.toLowerCase()) >= 0;
      return okCat && okQ;
    });
    el('emptyState').classList.toggle('hidden', shown.length > 0);
    shown.forEach(function (p) {
      var out = p.lacak_stok && p.jumlah_stok <= 0;
      var card = document.createElement('article');
      card.className = 'card';
      card.innerHTML =
        (p.url_gambar
          ? '<img alt="" src="' + p.url_gambar + '">'
          : '<div class="tanpa-foto">FunBRAD</div>') +
        '<div class="body"><h3></h3>' +
        '<div class="harga"></div>' +
        (p.deskripsi ? '<div class="deskripsi"></div>' : '') +
        (out ? '<div class="stok-out">Stok habis</div>' : '') +
        '<button class="add-btn"' + (out ? ' disabled' : '') +
        '>' + (out ? 'Habis' : '+ Tambah') + '</button></div>';
      card.querySelector('h3').textContent = p.nama;
      card.querySelector('.harga').textContent =
        rp.format(p.harga_jual);
      var desc = card.querySelector('.deskripsi');
      if (desc) desc.textContent = p.deskripsi;
      var btn = card.querySelector('.add-btn');
      if (!out) {
        btn.onclick = function () {
          var cur = state.cart[p.id] || 0;
          if (p.lacak_stok && cur + 1 > p.jumlah_stok) {
            showAlert('Stok ' + p.nama + ' hanya tersisa ' +
              p.jumlah_stok + '.');
            return;
          }
          state.cart[p.id] = cur + 1;
          renderCart();
        };
      }
      grid.appendChild(card);
    });
  }

  function cartEntries() {
    return Object.keys(state.cart).map(function (id) {
      var p = state.produk.find(function (x) { return x.id === id; });
      return { produk: p, jumlah: state.cart[id] };
    }).filter(function (e) { return e.produk && e.jumlah > 0; });
  }

  function renderCart() {
    var box = el('cartItems');
    box.innerHTML = '';
    var entries = cartEntries();
    el('cartEmpty').classList.toggle('hidden', entries.length > 0);
    var subtotal = 0;
    entries.forEach(function (e) {
      subtotal += e.produk.harga_jual * e.jumlah;
      var row = document.createElement('div');
      row.className = 'cart-item';
      row.innerHTML =
        '<div><strong></strong><br><span class="catatan"></span></div>' +
        '<div><button class="jumlah-btn" data-a="-1">-</button> ' +
        '<strong>' + e.jumlah + '</strong> ' +
        '<button class="jumlah-btn" data-a="1">+</button></div>';
      row.querySelector('strong').textContent = e.produk.nama;
      row.querySelector('.catatan').textContent =
        rp.format(e.produk.harga_jual) + ' x ' + e.jumlah + ' = ' +
        rp.format(e.produk.harga_jual * e.jumlah);
      row.querySelectorAll('.jumlah-btn').forEach(function (b) {
        b.onclick = function () {
          var next = e.jumlah + Number(b.getAttribute('data-a'));
          if (next <= 0) delete state.cart[e.produk.id];
          else if (e.produk.lacak_stok &&
                   next > e.produk.jumlah_stok) return;
          else state.cart[e.produk.id] = next;
          renderCart();
        };
      });
      box.appendChild(row);
    });
    el('cartSubtotal').textContent = rp.format(subtotal);
    // Bar keranjang melayang (HP): jumlah item + total, muncul
    // begitu keranjang berisi.
    var count = entries.reduce(function (n, e) {
      return n + e.jumlah;
    }, 0);
    el('cartBarCount').textContent = count + ' item';
    el('cartBarTotal').textContent = rp.format(subtotal);
    el('cartBar').classList.toggle('hidden', count === 0);
    // Keranjang habis saat sheet terbuka: sheet menutup sendiri
    // karena tidak ada lagi yang bisa di-checkout.
    if (count === 0 && sheetTerbuka()) tutupSheet();
    simpanKeranjang();
  }

  el('searchInput').addEventListener('input', function (ev) {
    state.query = ev.target.value;
    renderProducts();
  });

  el('checkoutForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var entries = cartEntries();
    if (entries.length === 0) {
      showAlert('Keranjang masih kosong.');
      return;
    }
    var nama = el('namaPelanggan').value.trim();
    if (nama.length < 2) {
      showAlert('Isi nama Anda (minimal 2 karakter).');
      return;
    }
    var jenisPesanan = document.querySelector(
      'input[name="jenisPesanan"]:checked').value;
    var payMethod = document.querySelector(
      'input[name="payMethod"]:checked').value;
    var btn = el('checkoutBtn');
    btn.disabled = true;
    btn.textContent = 'Mengirim pesanan...';
    fetch(cfg.functionsBase + '/create-customer-order', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: cfg.publishableKey,
        Authorization: 'Bearer ' + cfg.publishableKey
      },
      body: JSON.stringify({
        token_meja: tokenMeja,
        nama_pelanggan: nama,
        jenis_pesanan: jenisPesanan,
        metode_pembayaran: payMethod,
        items: entries.map(function (e) {
          return { produk_id: e.produk.id, jumlah: e.jumlah };
        })
      })
    }).then(function (r) {
      return r.json().then(function (body) {
        if (!r.ok) {
          throw new Error(body.error || 'Pesanan ditolak server.');
        }
        return body;
      });
    }).then(function (order) {
      if (payMethod === 'qris') {
        return fetch(cfg.functionsBase + '/create-qris-payment', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: cfg.publishableKey,
            Authorization: 'Bearer ' + cfg.publishableKey
          },
          body: JSON.stringify({ pesanan_id: order.id })
        }).then(function (r) {
          return r.json().then(function (body) {
            if (!r.ok) {
              throw new Error(
                body.error || 'Pembayaran QRIS gagal dibuat.');
            }
            order.url_qris = body.url_qris;
            order.qris_expired_at = body.tanggal_kedaluwarsa;
            return order;
          });
        });
      }
      return order;
    }).then(function (order) {
      order.metode_pembayaran = payMethod;
      try {
        sessionStorage.setItem(
          'funbrad_last_order', JSON.stringify(order));
        // Pesanan berhasil: keranjang tersimpan dihapus.
        state.cart = {};
        localStorage.removeItem(kunciKeranjang);
      } catch (e) { /* penyimpanan tidak tersedia */ }
      location.href = 'konfirmasi.html?kode=' +
        encodeURIComponent(order.kode_pesanan) +
        '&meja=' + encodeURIComponent(tokenMeja);
    }).catch(function (err) {
      showAlert(err.message ||
        'Pesanan gagal dikirim. Coba lagi.');
      btn.disabled = false;
      btn.textContent = 'Kirim pesanan';
    });
  });

  el('cartBarBtn').onclick = bukaSheet;
  el('sheetClose').onclick = tutupSheet;
  el('sheetBackdrop').onclick = tutupSheet;
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') tutupSheet();
  });

  loadGerai();
  loadCatalog();
})();
