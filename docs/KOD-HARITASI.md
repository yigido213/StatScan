# Kod haritası (StatScan / Kovan) — yeni sohbetteki Claude için

Bu dosya, hafızası olmayan yeni bir Claude oturumunun projeyi 5 dakikada kavraması içindir. **Önce `CLAUDE.md` (kurallar + çalışma günlüğü), sonra bu dosya.** Günlük "ne zaman neyi yaptık" der; bu dosya "kod nerede, nasıl çalışır" der. Bir şeyi değiştirince bu dosyayı da güncelle (ilgili satırı).

## Tarama ve klasör izleme

- XZ, RAR, 7z ve CAB için yalnızca dış kabuk incelenir. scanBuffer bu biçimleri kısmi tarama olarak raporlar. Kontrol için tools/test/archive-download.mjs kullanılır.
- app/desktop/host.js içinde removeFolder ilgili klasörün bekleyen işlerini de kaldırır. Geçmiş temizlenirken disk yazımı başarısız olursa kayıtlar korunur. Kontrol için tools/test/watch.cjs kullanılır.

## Orbit ve Veyra

- Orbit aksiyonları kovan.orbit.actions anahtarında araç veya komut kimliği olarak saklanır. makePlanet kürenin dokusunu ve yüzey normallerini önceden hesaplar. Sürükleme iki eksende çalışır.

- #/home sabitlenen araçları ve sistem özetini gösterir. Tümü bağlantısı #/all kataloğunu açar. sys:overview ilk çağrıda ana işlemde saniyelik örneklemeyi başlatır. Son 30 ölçüm ekran değişse veya pencere küçülse de bellekte tutulur. Panel yalnız görünürken çizilir, ara yüzdeler geçmişe eklenmez. StatScan run döngüsü dosya başına sabit bekleme yerine zaman bütçesiyle arayüze döner.

- app/StatScan.html içinde boş adres veya #/orbit, Orbit’yi açar. orbitScene, CATS bağlantıları ve dalış animasyonu aynı kabuktadır. #/home doğrudan Veyra’ya gider. kovanHeroMark, WebGL düğümünü çizer. Görünüm app/theme/workspace.css dosyasındadır.
- riskLabel sonuç simgesini mevcut risk bandından seçer. Tarama animasyonu #prog görünürlüğünü izler. Kontroller tools/test/ui-fx.mjs, ui-shell.mjs ve ui-settings.mjs içindedir.

## StatScan Dinamik Analiz

- `app/dyn/statscan-dyn.js` DLL’nin PE başlığından x86/x64 mimarisini okur. Varsayılan DLL akışında `collector.ps1`, `dll-runner.cs.txt` kaynağını Windows Sandbox içinde uygun mimari için derleyip izlenen süreç olarak başlatır. Yükleme hatası dinamik rapora girer. `analysis.dllExport` ayarı varsa, uyumlu bir dışa aktarım için ilgili mimarideki `rundll32` kullanılabilir.
- `node tools/test/dyn-dll.cjs` mimari seçimini, Sandbox’a dosya aktarımını ve rapor bulgularını sınar.

## Malware Sandbox (Electron)

- Oturum belleğinde üst sınır 120.000 olaydır. Sınırda örnek süreç ağacına bağlı olaylar arka plan gürültüsüne göre önceliklidir. Canlı görünüm sekme başına yalnız son 240 olayı işler.

- Güvenlik menüsünde StatScan’in hemen yanında. `app/desktop/malware-sandbox.js` dosya seçimini, Windows onayını, `wsb` oturum kimliğini ve rapor dışa aktarımını yönetir. Analiz Durdur ile veya Sandbox penceresi kapandığında sona erer. 2 GB log sınırı ve 1 GB boş alan eşiği güvenlik nedeniyle oturumu bitirir. Yapılandırma `malware-sandbox-config.js` içinde üretilir. Sandbox ağ erişimi kapalıdır. Tools ile Sample salt okunur ve Logs yazılabilir tek paylaşımdır.
- `app/desktop/sandbox-setup.ps1` araçları yerelde kurar. Eksik araçlar için panel onaylı indirme sunar. FakeNet-NG arşivi v3.5 etiketindeki yerel SHA-256 ile sabitlenmiştir. `app/dyn/sandbox-bootstrap.ps1` geçici konuğun güvenlik duvarında FakeNet programına izin verir, dinleme bildirimlerini kapatır ve araçları başlatır. `collector.ps1` başlangıç ve bitiş farklarını çıkarır. Bu akışta bırakılan dosyalar için yalnızca yol ve hash raporlanır.
- `sandbox-log-reader.js` beklenen metin/JSON kayıtlarını sınırlandırır. `sandbox-report.js` gözlenip örnek süreç ağacına bağlanan olayların puanlarını canlı Şüpheli hareketler paneli ve final raporu için hesaplar. Durdur, konuk toplayıcısına salt okunur Tools paylaşımından sinyal verir. Sandbox penceresi erken kapanırsa son rapor diskteki kayıtlarla tamamlanır ve kısmi olarak işaretlenir. `node tools/test/sandbox-panel.cjs` log sınırlarını, HTML kaçışını, süreç ilişkisini ve puanlamayı test eder. `node tools/test/ui-sandbox.mjs` canlı görünümü ve panelin boyutlandırılmasını doğrular.

## Tauri v2 ana menü kabuğu

- `rust/kovan-tauri/` bağımsız Cargo projesi, mevcut `statscan-core` kütüphanesine yol bağımlılığıyla bağlanır. Yerel derleme: `cargo build --release --manifest-path rust/kovan-tauri/Cargo.toml --features custom-protocol`. Yerel çalıştırma: `cargo run --manifest-path rust/kovan-tauri/Cargo.toml --features custom-protocol`.
- Home karşılama paneli kompakt K amblemini ve hızlı eylemleri gösterir. Araçlar kategori başlıkları altında doğrudan açılır. Ayarlar > Görünüm > Arka plan renkleri tercihi açık ve koyu modla birlikte çalışır ve yerelde kovan.palette anahtarıyla saklanır.
- Tauri doğrudan `app/StatScan.html` ve göreli tema dosyalarını yükler. Home, kenar çubuğu ve kategori yönlendirmesi mevcut HTML'de çalışır. Yerel pencere başlığı kategoriyle eşleşir. En dar içerik genişliği 390 mantıksal piksel. Windows'ta `-- --transparent` ile şeffaf pencere katmanı açılır. Sayfa kendi tema arka planını çizer.
- `build.rs` preload'dan yöntem adlarını okur. `src/bridge.js` bunları `window.statscanHost` olarak sunar. Ayarlar, yerel depo, pencere ve tarama Rust komutlarına gider. Blitz, oyun, güncelleyici, ACCESSMOD ve diğer masaüstü kanalları Türkçe durum mesajı verir.
- `src/scan.rs` kullanıcının seçtiği dosyayı parçalar halinde alır, boyut sınırını uygular ve mevcut Rust çekirdeğini arka planda çağırır. Rust çekirdeğinin kapsamı motorun mevcut denetimleriyle sınırlıdır. Özel kural paketi veya güven listesi gerektiren taramalar mevcut JavaScript motoruyla yapılır.
- `src/settings.rs` Tauri'ye ait uygulama ayarlarını saklar. Masaüstü paketi ve güncelleme kanalı için yapılandırma varsayılanı paketleme kapalıdır.

## Genel yapı
- EXE Dumper’daki “Bellekte kod ara” işlemi seçili PID için `VirtualQueryEx` ile `MEM_PRIVATE` ve `MEM_MAPPED` çalıştırılabilir bölgelerin özelliklerini listeler. Sorgu anındaki bellek haritasını gösterir.
- Güvenlik → EXE Dumper, `StatScan.html` içinde `packAudit` ile diskteki EXE’yi inceler. `desktop/process-dump.js` kaydetme diyaloğunu ve PE imza doğrulamasını yönetir. `desktop/process-dump.ps1` geçerli oturumda tam yolu eşleşen örnekleri listeler, seçilen işlemin yolunu ve başlangıç zamanını doğrular, ana modülün bellekteki başlık ve bölümlerini salt okunur erişimle analiz için PE dosyasına yazar. Bir bölüm okunamazsa geçici çıktı silinir.
- **Uygulama**: Windows Electron uygulaması "Kovan" (StatScan'in yeni adı). Çoğu araç yalnız masaüstünde çalışır; arayüz tarayıcıda da açılır ama host gerektiren araçlar orada kapalıdır.
- StatScan 5.0, Tarama ve Geçmiş ile aynı sekme çubuğunda Arşiv Ağacı görünümünü sunar. Bu oturumda taranan dosyalar grafiğin üstündeki kök düğümlerdir. Düğüme tıklayınca ZIP/JAR ve PE içindeki ZIP/SFX girdileri, aşağı doğru noktalı oklarla bağlanan kardeş düğümler olarak açılır. Grafikte geniş dallar altışar öğe gösterilir. Panel, sol fare tuşuyla yatay ve dikey sürüklenebilir. Liste görünümü iç içe satırları ve sağda dosya ayrıntılarını gösterir. Görünüm tercihi yerelde saklanır. Geçiş sırasında açık dallar ve seçilen dosya korunur. Arama üst düzey ve açılmış arşiv dallarını kapsar. Seçilen girdi, boyut ve CRC denetiminden sonra statik olarak taranabilir veya kaydedilebilir.
- Statik taramanın İçerik bölümünde, taranan ZIP/JAR girdileri ve PE içindeki ZIP/SFX arşivi tek tek kaydedilebilir. İndirme verisi canlı sonuca bağlıdır. ZIP girdisinin boyutu ve CRC değeri indirmeden önce doğrulanır. Masaüstü kayıt penceresi İndirilenler klasöründen açılır.
- **Tek dosya arayüz**: `app/StatScan.html` (~1,4 MB). HTML + CSS + tüm arayüz JS'i. Elle baştan yazma; hedefli düzenle. Motor parçaları `src/engine/NN-*.js` içinde yazılır, `node tools/inject.mjs` ile HTML'e yerleştirilir.
- **Host (ana süreç)**: `app/desktop/host.js` tek dosya, içinde bağımsız modüller (hepsi `const XMOD = (() => {...})()`): `OBFMOD`, `COMPMOD` (derleyici), `ACCESSMOD` (sahip/Notlarım/Yönetim — **güvenlik hassas, dokunma**), `SYSMOD` (görev yöneticisi, ağ), `LOLMOD` (Blitz — eski adı League Asistanı), `FLOWMOD` (Uygulama Akışı; GAMEMOD'dan önce, MEMMOD diliminin dışında), `GAMEMOD` (Oyun Ayarlayıcı), `MEMMOD` (RAM analizi). Sıra önemli: `mem-host.cjs` kaynak taramasında MEMMOD..riskyList dilimine bakar; GAMEMOD MEMMOD'dan önce durmalı.
- **Köprü**: `app/desktop/preload.js` arayüze dar bir API verir (`window.statscanHost.lolXxx(...)`); argümanları burada şekillendirilir (arayüz yol/URL gönderemez). `app/desktop/app.js` pencere + modül bağlama (ör. `lol: { dataDir }`).
- **Güncelleme (YENİ: depodan doğrudan)**: yayın = `main`'deki `app/` değişimi; ayrıntı aşağıda 'Depodan doğrudan güncelleme'. ESKİ yol (`latest.json` + imzalı `.ssu`, `tools/make-ssu.mjs`, `app.js` DEFAULT_FEED) yalnız son geçiş paketi ve `update.repo=false` kaçış yolu için duruyor; artık paketleme yapılmaz. `app/` altına yeni dosya/uzantı eklenecekse `REPOMOD.EXT_OK`/`LIM` sınırlarına bak; kod yine host.js/StatScan.html içine yazılır.
- Arayüz modülleri `MODULES` listesinde (kategori: Güvenlik / Windows / Oyun / Minecraft / Kodlama); her araç `#app-<id>` paneli + bir `kovanXxx` IIFE'si. İngilizce çeviri `KT()`/EN sözlüğü (Türkçe metin eklersen EN karşılığı da ekle; `ui-lang.mjs` Türkçe kalıntı tarar).

## Windows uygulama simgesi

- Electron ana penceresi `app/desktop/assets/icon.png` dosyasını, Tauri yapılandırması aynı PNG ile `icon.ico` dosyasını kullanır. ICO, görev çubuğu ve Explorer için 16–256 piksel çözünürlükler içerir. Depodan doğrudan güncelleme Electron pencere simgesini yeniler. EXE’ye gömülü simge Windows paketinin kaynak bölümünde bulunur.

## Ana sayfa animasyonları

- `StatScan.html` içindeki `kovanHeroMark`, altıgen çerçeveyi ve K harfini WebGL ile çizer. Ana başlık alanındaki fare hareketi amblemin açısını ve yüzey yansımalarını değiştirir. Fare ayrıldığında amblem başlangıç açısına döner ve çizim döngüsü durur.
- `theme/workspace.css`, WebGL kullanılamadığında aynı silüeti CSS ile gösterir. Sistem hareket azaltma tercihi ve Kovan'ın arayüz animasyonu anahtarı ambleme de uygulanır. Hover davranışı `tools/test/ui-fx.mjs` ile kontrol edilir.

- Ana sayfada dikey fare tekerleği kaydırmasını `StatScan.html` içindeki `kovanFx` yumuşatır. Art arda tekerlek hareketleri tek kaydırma olarak devam eder. Kaydırma çubuğu tema rengini kullanır. Efekt, Arayüz animasyonları ayarına ve sistemin hareket azaltma tercihine uyar.

- Ana sayfa çalışma alanının genişliğini kullanır. Araç kategorileri alt alta dizilir. Her kategorinin kartları kendi satırında pencere genişliğine göre yan yana gelir. Sabitleme denetimleri kompakt kartların yanında yer alır ve dar alanda alt alta geçer.
- Geniş masaüstü görünümünde otomatik güncelleyici düğmesi varsa karşılama paneli ve asistan oku, düğmenin yüksekliğine göre aşağı yerleşir.

## Görev Yöneticisi kaynak kullanımı

- `StatScan.html` içindeki `kovanSys`, Basic ve Extended süreç tablolarında işlemci ve bellek hücrelerine kullanımla orantılı renk verir. Basic görünümündeki Disk G/Ç sütunu da aynı vurguyu kullanır. Her sütunun renk ölçeği sabittir ve aramadan, sıralamadan veya şüphe puanından bağımsızdır.

## Görev Yöneticisi GPU
- GPU kullanımı ve toplam VRAM için `nvidia-smi`, Windows süreçleri için GPU Engine ve GPU Process Memory sayaçları kullanılır. `sys:gpu` kanalını `preload.js` içindeki `sysGpu()` arayüze bağlar. GPU sekmesindeki sonlandırma mevcut onaylı `sys:kill` kanalından geçer.

## Depodan doğrudan güncelleme (REPOMOD + `app.js` `repoHandOff`/`checkRepo`)

Açılış ve elle denetim aynı işi paylaşır. Elle denetim durum göstergesini açar. Önceki yapıda SHA-1 ve boyutu eşleşen dosyalar yeniden kullanılır; kalanlar altılı gruplarla indirilir ve doğrulanır.
- Kovan’ın ekranda görünen beta etiketi app/StatScan.html içindeki KOVAN_VER değeridir. Her uygulama yayınında bir kez artırılır: 0.5.9 → 0.6.0, 0.9.9 → 1.0.0.
- **Akış**: `checkRepo` → `REPOMOD.check({dataDir})`: (1) `GET /repos/yigido213/StatScan/git/ref/heads/main` (son commit; aynıysa dur = 1 istek), (2) commit → kök ağaç → `app` girdisinin ağaç sha'sı (= SÜRÜM KİMLİĞİ; yalnız `app/` değişirse değişir), (3) `app` ağacı `?recursive=1`, (4) her dosya `raw.githubusercontent.com/<commit>/app/<yol>` (commit'e sabit) → boyut + git blob sha1 listeyle eşleşmeli, `.js`/HTML betik/JSON yalnız derlenir (shebang/BOM serbest, hiçbir şey çalıştırılmaz), (5) `userData/kovan-repo/builds/<ağaç12>/` altına yazılır + `.kovan-build.json` (her dosyanın sha1/boyutu), `state.json` güncellenir. Sonra `offerRestart` ('Sürüm <commit7> hazır').
- **Açılış**: `app.js start()` ilk iş `repoHandOff(ctx)`: `repoEnabled()` (config `update.repo !== false`) + `REPOMOD.pickBoot()` (dosyaları yeniden doğrular; `boot.tries` ≥ 2 ise geri alır) → depodaki `desktop/app.js`'i `require` edip `start({...ctx, root: yapı, repoRoot, repo:{tree,commit,msg}})` çağırır; yükleyicinin `ctx.version/source/updater/bundledRoot/publicKey` ALANLARI AYNEN kalır (yükleyici `cleanOld/markGood` bunlara güveniyor). Yapı `require` edilemezse → `rollback` + uygulamayla gelen yola düşer; `start()` fırlatırsa → `rollback` + `app.relaunch()`. Pencere açılıp 4 sn sonra `markGood(tree)` sayacı sıfırlar. Devredilen `app.js` kendi içinde `ctx.repoRoot` görüp tekrar devretmez.
- **Durum** (`state.json`): `current`, `previous` (yalnız bu ikisinin klasörü tutulur), `checked`, `boot`, `bad` (çöken ağaçlar; tekrar indirilmez → 'blocked'), `lastRollback`. Bozuk/yanlış `state.json` = boş durum (çökmez).
- **Sınırlar/denetimler**: `LIM` (60 dosya, dosya 8 MB, toplam 32 MB), `EXT_OK`, `SEG_OK` (yol parçaları), `REQUIRED` dosyalar, sembolik bağlantı/alt modül/büyük-küçük harf çakışması reddedilir, `HOSTS` yalnız api.github.com + raw.githubusercontent.com (yönlendirme dahil her sıçramada denetlenir). Kaynak taraması testte: kabuk/exec/eval yok.
- **Güven**: imza YOK; kök = GitHub hesabı + `main` (bkz. CLAUDE.md 'Sürüm yayınlama'). Anonim GitHub API sınırı 60/saat/IP; normal denetim 1 istek (değişmediyse), güncellemede ~4 JSON + dosya sayısı kadar raw (raw sayılmaz).
- **Kapatma/sıfırlama**: config `update.repo=false`; Yardım > 'Depodan yüklenen sürümü sıfırla…' (`REPOMOD.reset`).
- Testler: `repoupd-host.cjs` (sahte GitHub; `--live`: GERÇEK GitHub, `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=...` gerekebilir), `repoupd-boot.cjs` (gerçek `app.js` açılış devri, sahte Electron). DENENMEDİ: gerçek Windows/Electron, gerçek `.ssu` → depo geçişi.

## Kovan Asistanı (`kovanAssistant` + `assist:chat`)

- Windows'ta EXE'nin yanındaki `Kovan-AI` klasöründeki `llama-server.exe` (CUDA DLL'leriyle) ve `qwen3.5-9b-q4_k_m.gguf` yerel motoru etkinleştirir. Panel açılışında `assist:warm` çağrılır. Motor rastgele bir loopback portu ve süreç başına erişim anahtarı kullanır. 10 dakika boşta kalınca model belleği boşaltılır ve Kovan kapanınca süreç durdurulur. Klasör eksikse mevcut Ollama bağlantısı kullanılır. Git güncellemesi motoru veya modeli taşımaz.

- Sağ kenardaki ok paneli açıp kapatır. Sol kenar fareyle veya ok tuşlarıyla yeniden boyutlandırılır. Genişlik `kovan.assist.width` anahtarında saklanır. Mesaj kutusu panelin altındadır. Uygulama kısayolları Ayarlar ve komut paletindeki Uygulama Akışı yöneticisindedir.
- Masaüstü hostu `127.0.0.1:11434/api/chat` üzerinden Ollama'ya bağlanır. Model `qwen3.5:9b-q4_K_M` ve bağlam 4096 tokendir. Düşünme modu sohbetten açılır. Son dört tamamlanmış mesaj çifti pencere belleğinde tutulur.

## Uygulama Akışı (FLOWMOD + `kovanFlow`)

- Sütunun altında Discord davet bağlantısı (`#kv-flow-discord`) var. Tıklanınca masaüstü uygulamasının mevcut dış bağlantı işleyicisiyle açılır.
- Sağ kenarda (≥1100 px, yalnız masaüstü köprüsü varsa) yukarıdan aşağı yavaş akan, döngüsel uygulama sütunu. Kullanıcı exe/lnk/url veya https web girişi ekler; tıklayınca açılır. Kendi tarayıcı = kullanıcının tarayıcısı (exe/lnk ya da https girişi); Kovan içi tarayıcı YOK.
- Host (`FLOWMOD`, `uygulamaakisi.json`): handlerlar `flow:list/add/addWeb/suggest/addSuggested/rename/remove/order/open`. Arayüz yol/URL göndermez; yalnız kimlik. Dosya host dialoguyla ya da Başlat menüsü taramasıyla (sid) seçilir; uzantı .exe/.lnk/.url, UNC/göreli yol reddedilir, web yalnız https, en çok 24 uygulama. Kabuk/ağ/exec yok (testle kaynak taranır); yanıtlarda dosya yolu yok. Engelli kurulumda `flow:` kanalları kapalı (ACCESSMOD sarmalayıcı).
- Arayüz: tek rAF döngüsü, offset += hız*dt; hız üzerine gelince/odakta/pencere açıkken 0'a yumuşar; az uygulamada kopyalarla doldurulur; derinlik ölçeği + opaklık + sallanma; tekerlek kaydırır; klavye odağı ortalar. `data-fx="off"` veya hareket azaltmada durağan liste. Ayarlar'da anahtar + düzenle; komut paletinde iki komut. localStorage `kovan.flow`='0' = gizli.
- Testler: `flow-host.cjs` (64), `ui-flow.mjs` (71).
- `flow:suggest` artık TÜM Başlat menüsü kısayollarını döndürür (tanıdık adlar önce; 'Uninstall/Readme/Help' vb. elenir), her öğede `location` (kısayol hedefinin kurulu klasörü, `deps.readShortcut` ile) ve `known`; arayüzde arama kutusu. Kullanıcı exe aramak zorunda kalmaz.

## Otomatik güncelleyici (UPDMOD + `kovanUpd`)
- Arayüzde `#kv-upd-bar`, akış sütununun solunda görünür (≥1100 px). `#kv-upd-pop` ile liste ve ayrıntılar açılır. Ayrıntıdaki **Yenile** önbelleği atlar. Açılışta ve seçilen kontrol aralığında (5, 15, 30 veya 60 dk, varsayılan 15) takip edilen uygulamalar denetlenir. `#kv-upd-notice` yeni sürümleri listeler ve satıra tıklayınca ilgili ayrıntıyı açar. Aralık ve gösterilmiş bildirimler `localStorage` içinde tutulur.
- Host `UPDMOD`, `upd:list/discover/add/addFile/remove/check/scan/download/apply` kanallarını sağlar. Takip listesi `guncelleyici.json` dosyasında durur. Electron `app.js`, Discord sorgusu için ağ oturumunu host'a verir. `preload.js`, arayüzden uygulama kimliği ve kontrol seçeneklerini alır.
- Discord Stable için kısayol hedefi ve `%LOCALAPPDATA%/Discord` altındaki geçerli `app-X.Y.Z/Discord.exe` kurulumları okunur. `packages/RELEASES` içindeki kayıt varsa kullanılır. Yürütülebilir dosyanın mimarisiyle Discord'un Windows manifesti sorgulanır ve sayısal sürüm parçaları karşılaştırılır. Panel bağlantı, HTTP, zaman aşımı, geçersiz yanıt ve okunamayan yerel sürüm durumlarını gösterir. **İndirme sayfasını aç** sabit `https://discord.com/download` adresini açar. Discord Stable için host kurulum çağrısını reddeder.
- Diğer uygulamalar için `winget upgrade` ve hedefli `winget list` tabloları kullanılır. İki komutun da `Available` sütunu değerlendirilir. Komut hataları ayrı durum döndürür. Açık kullanıcı işlemiyle yapılan denetimden sonraki 30 dakika içinde **Güncelle** düğmesi mevcut `winget upgrade --id <kimlik> -e --silent …` akışını başlatabilir.
- `upd-host.cjs` ve `ui-upd.mjs` sürüm, hata, önbellek, dönemsel kontrol, bildirim ve mevcut WinGet işlemlerini kapsar. Windows/Electron 33'te gerçek Discord x64 manifesti ve Steam WinGet sorgusu ayrı test profiliyle doğrulandı. WinGet kurulumu testte sahte komutla çalıştırıldı.

- x86 ve ARM64 Discord kurulumları ile standart dışı Başlat menüsü kısayolları ayrı doğrulama gerektirir.

Şampiyon havuzu sırası Top, Jungle, Mid, ADC, Support. `roleChampStats` Riot takım pozisyonunu önceliklendirir. Eski kayıtlarda Çarp ve destek görevi eşyası önceliklidir. Takımda tek bir oyuncuya ait geçerli koridor kaydı şampiyonun alışılmış rolünden daha ağır basar. Tekrarlanan roller takım dizilimiyle çözülür. Standart beş rollü kuyrukların dışındaki maçlar şampiyonun bilinen rolüne göre gruplanır. Tahmini rol içeren kartlar yıldızla işaretlenir. Kişisel Riot API ile “Eski maçları getir” işlemi eski istemci kayıtlarında eksik takım pozisyonlarını da kontrol eder.

Blitz kartının sürümü `app/StatScan.html` içindeki `MODULES` → `lolcounter.ver` alanından gelir. Blitz değişikliklerinde bu alan aynı yayında güncellenir.

Blitz, Riot API ile kendi ve aranan oyuncunun profil simgesi/seviyesini Summoner-V4 üzerinden alır. Veri yoksa oyuncunun baş harfi görünür.

Birlikte oynadıklarım tablosu eşitlemede alınan en güncel profil simgesini gösterir. Simge bilgisi yoksa baş harf görünür. Tablo eşleşen Riot adı ve etiketi üzerinden LCU/Riot API kimliklerini birleştirir. Aynı PUUID ile gelen ad değişiklikleri ve yinelenen maçlar da tek sayılır.

`app.js` şampiyon seçiminde iki takımı gösteren, odak almayan bir pencereyi oturum başına bir kez açar. Seçim bitince kapanır. Satırlar `lol:lcu` yerel verisinden gelir.
Blitz, oyuncunun koridorundaki rakibin karşı seçimlerini OP.GG’den alır. Windows’ta bu istek sistemin `curl.exe` istemcisini kullanır. Bağlantı hatası 10 saniye sonra tekrar denenebilir.

Başka oyuncunun özet maçında kadro eksikse analiz ekranı `lol:player:match` çağırır. Yalnız önbellekteki profil maçlarına izin verilir; ortak yerel kayıt, LCU ayrıntısı ve yapılandırılmış Riot API sırayla denenir.

## Blitz = eski 'League Asistanı' (LOLMOD + `kovanLol`)

- Maç kartında boş alan içerikleri yaymaz: `.bz-stats` içerik genişliğinde `max-content` sütunlar/14px aralık, `.bz-row` soldan flex/12px aralık, büyü/eşya grubu 12px aralık. Geniş kartta ana bilgi alanı en çok 460px; takım listesi bitişiğinde, kalan yer sağda boş kalır. 701–780px kartlarda orta sütun daralır; ≤700px takımlar alt satıra geçer.

- Maç ayrıntısı: karta veya `Detayları göster` düğmesine tıklanınca Blitz içinde ayrı `#lg-match-screen` ekranı açılır. Üstte maç özeti ve beş maç sonu karşılaştırma grafiği, altta iki takımın kadrosu ve oyuncu istatistikleri yer alır. Eksik kayıtlarda veri kapsamı gösterilir.

- Maç ekranı tıklanınca kurulur. Geri düğmesi veya Escape, mevcut listeyi filtre ve kaydırma konumuyla geri getirir. Grafikler kompakt kutularda yer alır. Kadrolarda geniş portreler, büyük yazı ve ayrı bir eşya satırı bulunur. Dar ekranda takımlar alt alta dizilir.

- Analiz kadrosunda oyuncu adı ve portresi, önce Riot Kimliği, yoksa kayıtlı PUUID ile oyuncu profilini açar. LCU kullanılamadığında yapılandırılmış Riot API denenir; ikisi de sonuç vermezse kayıtlı kimlik gösterilir.

- Analiz kadrosu oyuncu başına D/F büyülerini, ana rünü ve ikincil yolu geniş ekranda oyuncu adı ile KDA arasındaki sütunda, dar ekranda KDA altında gösterir. Riot CDN rün simgesi alınamazsa aynı varlık için CommunityDragon denenir. Eski kadro kayıtları bir sonraki eşitlemede oyuncuya göre tamamlanır.

- Maç büyüleri/rünleri: `normMatch` iki büyüyü D/F sırasında `spells` olarak kaydeder; Riot match-v5 `summoner1Id/2Id` aynı yola çevrilir. Eski kayıtların eksik alanları sonraki senkronizasyonda tamamlanır. Kartta istatistik/eşya arasında 2×2: solda iki büyü, sağda ana rün ve ikincil ağaç. `lol:icon` spell/rune türlerini yalnız Data Dragon metadata kimliği→izinli PNG yolu ile çözer; sürümlü spell, `/cdn/img/perk-images/` rün yolu; isim tooltip/erişilebilir etikette. Eksik maç verisi tahmin edilmez.

- Blitz maç kartı LP etiketi: `matchCard` sonunda `.bz-lpbig` (yalnız `lpDelta` kesin biliniyorsa ve maç yeniden değilse; kazanılan LP `--lg-win` mavi, kaybedilen `--lg-loss` kırmızı, 0 nötr). Geniş kartta takım listesinin sağında 4. grid sütunu; kart konteyneri ≤780 px iken ana bloğun altına iner. Test: `ui-lol.mjs` ('LP değişimi…', 1920 px).
- Blitz hareket katmanı (CSS bloğu `Blitz motion v2`, hepsi `prefers-reduced-motion: no-preference` + Ayarlar'daki animasyon anahtarı `html[data-fx=off]` altında): SÜREKLİ — `.lg-bg::after` + `.lg-sc.on::after` rastgele serpilmiş parçacıklar (iki katman, `box-shadow` noktaları iki kez yinelenip `bzx-motes` ile kayar; ızgara/döşeme YOK), `.lg-sc.on .gl` aurora, rank amblemi süzülmesi, avatar parlaması, rank çubuğu parlaması, maç kartı süpürmesi (`.bz-match::before` + imleç ışığı `--mx/--my`) ve ilk 8 kartta kenar parlaması. GİRİŞ — yalnız `#app-lolcounter.bzx-in` iken (`bzxEnter()`: setTab, openMatch/close, `#/lolcounter` rotası; 2 sn sonra kalkar) kahraman/sekme/kart/şampiyon karosu/maç ekranı girişleri ve karşılaştırma çubuğu dolumu; böylece 3 sn'lik sessiz yenilemede DOM yeniden kurulsa da animasyon tekrar oynamaz. Etkileşim: hover kaldırma/ikon büyütme/buton parlaması, basınca küçülme. Testler: `ui-lol.mjs` ('hareket serbestken…', 'giriş animasyonu…').

- Blitz metin seçimi kapalı (`user-select:none`); input/textarea/contenteditable yazı seçimi açık. Maç kartı: 52px portre, esnek istatistik/eşya alanı, 158px iki takım sütunu. `.lg-matches` container query: ≤700px takım altta, ≤440px eşyalar istatistik altına geçer. Eşikler/gerçek maç verileri korunur.

- Maç kartı KDA rengi (`matchCard`, `.bz-st.k`): <5 gri (#aeb7c4), 5–<10 tok sarı (#ffa500), 10–<15 açık mavi (#55c7ff), ≥15 zümrüt (#1edb96). Eşikler yuvarlanmamış (K+A)/max(1,D) değeriyle hesaplanır. KDA referansa uygun 14px/700 Segoe UI/Arial, -.15px harf aralığıyla gösterilir; diğer maç istatistikleri 800 ağırlıktadır. Blitz geri bağlantısı absolute konumlanır, lg-wrap üst dolgusu 52px: sticky arka plan bölümün en üstünden başlar, bağlantının marjı boş şerit oluşturmaz.

Adı arayüzde **Blitz**; araç kimliği/rota hâlâ `lolcounter` (`#/lolcounter`, `#app-lolcounter`, `lolcounter.json`), host kanalları `lol:*`. Kategorisi **Oyun** (`#/c-oyun`; Oyun Ayarlayıcı arayüzden kaldırıldı). Genel bakıştaki **Eski maçları getir** düğmesi `lol:sync` kanalına `deep: true` yollar. LCU son 100 maçın listesine kadar tarar. Riot API son 100 kimliğe bakar ve basış başına en çok 10 eksik maç ayrıntısı ister. LP geçmişi kuyruk seçicisinin solunda Son 20 kayıt, Son 60 kayıt ve Tüm kayıtlar seçenekleri bulunur. Aralık yalnız kayıtlı LP verilerini gösterir. Profil başlığındaki **Güncelle / Otomatik yenile / Verileri sil** düğmeleri kullanıcı isteğiyle KALDIRILDI (arayüzde yok; host `lol:data:clear` kanalı duruyor ama düğmesi yok). Yenileme kendiliğinden: `setAutoSync()` zamanlayıcısı varsayılan 3 sn'de bir `doSync(true)` çağırır (sessiz kip: yalnız yeni maç/derece varsa mesaj + sekmeyi yeniden çizer), meşgulken atlar, sekme gizliyken durur, istemci bulunamadıysa 15 sn'de bir dener. Aralık gizli ayarla değişir: `localStorage 'kovan.lgauto'` = 0 (kapalı) / 1 / 2 / 3 sn; arayüzde seçici yok. Veri yokken boş durumda küçük bir 'Güncelle' düğmesi (`#lg-sync2`) kaldı. Testte varsayılanı kapatmak için `ui-lol.mjs` `page()` yardımcısı `kovan.lgauto='0'` yazar.
Veri akışı (hepsi arka planda, tarayıcı açmaz; yalnız sabit sunucular):
- **Data Dragon** (`ddragon.leagueoflegends.com`): şampiyon listesi/istatistikleri (`champion.json`, yerel dil tr_TR→en_US), yetenek metinleri (`champion/<id>.json`; `enemytips` KULLANILMAZ — Riot güncellemiyor), rünler (`runesReforged.json`), şampiyon/eşya simgeleri.
- **Hat verisi**: Meraki Analytics `cdn.merakianalytics.com/riot/lol/resources/latest/en-US/champions.json` → yalnız `id` + `positions` özeti `lolcounter-cache/roles.json` (7 gün TTL). Roster'daki her şampiyona `c.pos` (['top','jungle','mid','bot','support']) eklenir. **Hat filtresi her yerde `roleFit(c, role)` ile yapılır**: `c.pos` varsa yalnız ona bakar, yoksa (veri alınamadı/yeni şampiyon) ana sınıftan kaba tahmin. `roleWeights` (hat tahmini) da `c.pos`'u kullanır. Yeni bir öneri/liste yazarken şampiyon filtrelerken **`roleFit` kullan**, etiketlere (`tags`) doğrudan bakma (Bard'ın üst hatta çıkması böyle oldu).
- **CommunityDragon**: derece amblemleri (`lol:icon` kind 'rank'); arayüz PNG'nin saydam kenarını `cropAlpha()` ile kırpar.
- **League istemcisi (LCU, 127.0.0.1)**: `LCU_OK` beyaz listesi (yalnız GET: seçim oturumu, hesap, derece, maç geçmişi, rün sayfaları). **TEK yazma türü**: `LCU_WRITE_OK` (`/* LCU-WRITE-BEGIN..END */`) — `POST /lol-perks/v1/pages` ve `DELETE /lol-perks/v1/pages/<id>`; yalnız adı 'Kovan …' ile başlayan kendi sayfamız, her yazmada onay penceresi, rün yapısı doğrulanır, yazdıktan sonra okunup kontrol edilir. Oyuna/belleğe dokunma YOK (testle kaynak taranır).
- **Riot Live Client API** (127.0.0.1:2999, yalnız GET `allgamedata`, `LIVE_OK`): canlı maç.
- **counterpick.lol** (İSTEĞE BAĞLI, varsayılan KAPALI, açmak onay ister): yalnız GET, yalnız `/matchup/<ben>-vs-<rakip>/` ve `/champion/<rakip>/counters/` (`cpGet` regex), ≥1 sn aralık, 6 sa önbellek, yalnız sayı alınır. Gerçek HTML'iyle denenmedi.
- **Kullanıcının kendi https dış veri adresi** (`statsUrl`): onay penceresi, yerel/özel ağ reddedilir, yalnız sayı okunur.

Puanlama: `heuristic()/adv()` (menzil, zırh/BD, sınıf kuralları — kaba, gerçek maçtan öğrenilmemiş), `rank()` (50+delta; dış veri %70/%30 ağırlıkla; kişisel kayıt Wilson alt sınırı ile en çok %60; havuz +4), `banPicks()`, `compAnalysis()`.
Eşya önerisi (`lol:items`): `parseItems()` Data Dragon `item.json`'dan yalnız Summoner's Rift (harita 11), tamamlanmış (`into` boş) satın alınabilir eşyaları + son kademe ayakkabıları alır (en_US sürümü: `Grievous Wounds`/`Lethality` metni için; yerel dil yalnız ad için, `items-<sürüm>.json` + `itemnames-…` önbelleği). `buildItemAdvice()` rakip takımın hasar dağılımından (`teamProfile`) zırh / büyü direnci / yara azaltma (kısa elle `SUSTAIN` listesi) / delme / ayakkabı bölümleri çıkarır; şampiyonun AD/AP/Tank türüne göre ters hasar eşyalarını eler; destek hattında öneri yok. KABA kural — kazanma oranı değil. Arayüz: `itemsCard()` (kovanLol), canlı maç + şampiyon seçimi panelinde `#lg-items`.
Canlı/seçim: `parseLive`, `analyzeLive`, `assignRoles` (120 permütasyon, hat tahmini güveni), `roleWeights` (etiket + büyüler + oyunun verdiği position + `c.pos`).
Handlerlar (`createLolHost(deps).handlers`): `lol:status/champs/pool/suggest/record/hist/tips/lcu/sync/profile/lp/matches/stats/bans/comp/icon/live/runes/runes:suggest/runes:apply/cp:get/cp:set/data:clear`. Durum `lolcounter.json`, önbellek `lolcounter-cache/` (kullanıcının bilgisayarında).

Blitz profil ve maç verisi, LCU ve Riot API için PUUID ile ayrılır. `lol:sync` kimliği doğruladıktan sonra ilgili maçları ve LP kayıtlarını etkinleştirir. Sessiz yenileme, hesap değiştiğinde boş sonuçta da sekmeyi yeniden çizer. Eski maçlar, kendi oyuncu kaydında PUUID varsa ilgili hesaba aktarılır. Sahibi doğrulanamayan maç ve LP kayıtları yerel dosyada arşivlenir. LP geçmişi güncellemeden sonra yeniden kaydedilir.
**Rank filtreli eşleşme verisi + notlar + açılış bindirmesi** (LOLMOD, `lol:mu*`, `lol:note:set`, `lol:ov:*`): Kaynak-bağımsız normalize şema `{ matchup: { patch, ranks: { iron..challenger: { games, wr, items: { start|boots|core|slot4|slot5|slot6: [{id,games,wr}] } } } } }`; `parseMu` doğrular (yalnız sayı okunur), `aggMu(parsed, sel)` seçili rank ya da `all` = yalnız Emerald/Diamond/Master/Grandmaster/Challenger, oyun sayısıyla ağırlıklı (kazanma = Σ wr·games/100; eşyalar id'ye göre birleşir, ilk 6). Veri kaynağı şimdilik kullanıcının kendi https adresi (`lol:mu:url:set`, şablon `{me}`/`{enemy}`/`{role}`, host onayı, yerel/özel ağ reddedilir); **gerçek Lolalytics bağdaştırıcısı YAZILMADI** (gerçek ağ örneği bekleniyor). Eşya adları Data Dragon'dan id ile. `lol:mu` durumları: ok/off/none/net/norank. Kaynak verisi varken sezgisel 'Tahmin' eşya kartı gösterilmez. Eşleşmeye özel KİŞİSEL not (`lol:note:set`, ≤600 karakter, ≤300 kayıt) — otomatik ipucu verisi yok. Arayüz: `muCard()` (#lg-mudata), `muNoteBox()`, `muUrlForm()`, `ovToggle()`; Canlı takım listesi saniyede bir yerel bağlantıdan güncellenir. Ağ kullanabilen öneriler ayrı okunur. Önceki yenileme sürerken veya not düzenlenirken yeni istek atlanır. **Açılış bindirmesi**: ayar `lol:ov:get/set` (varsayılan kapalı, 8–60 sn); `overlayDecide(prevIn, cfg, live)` (oyun dışı→oyunda geçişi, yalnız classic) ve `lolOverlayHtml(secs)` (kendi içinde, CSP'li, dış adres yok, yalnız textContent) host.js LOLMOD'da; pencereyi `app/desktop/app.js` `startOverlay()/openOverlay()` açar (6 sn'de bir `lol:live` yoklar; çerçevesiz, saydam, hep üstte, odak almaz, `showInactive`). Yalnız Borderless/Pencereli oyunda görünür (özel tam ekranda görünmez). **BİLEREK YOK**: düşman Flash/büyü/ulti bekleme sayacı ve durum tetikli 'şimdi şunu yap' uyarısı (Riot politikası yasaklıyor); bindirme yalnız statik maç öncesi bilgi gösterir. Testler: `lol-host.cjs` (rank/aggregation/not/bindirme kararı), `ui-lol.mjs` (kart, rank listesi, not), `ui-overlay.mjs` (bindirme sayfası).

**Tab altın farkı bindirmesi** (LOLMOD, `lol:gold`, `lol:gold:get/set`): Oyun sürerken Tab'a BASILI tutunca skor tahtasının üst kısmında ortalanmış kompakt bir şeritte solda kırmızı, sağda mavi takımın toplam EŞYA DEĞERİ, ortada öndeki takımın renginde ok ve fark, altında takım skoru görünür. Altında bağımsız beş satırda kırmızı/mavi oyuncu eşya toplamı ve fark rozetleri görünür. Satır aralığı ve dikey konum ekran yüksekliğiyle ölçeklenir. Bindirme önceki konuma göre ekran yüksekliğinin %1,5’i kadar aşağıdadır (1080p’de 16 px). `goldOf` = envanterdeki her eşyanın tam alış fiyatı × adet toplamı. Öncelik [League Wiki eşya kataloğu](https://wiki.leagueoflegends.com/en-us/Module:ItemData/data) (`buy`, eşya kimliği ve fiyat yönlendirmeleri), ardından Data Dragon (`gold.total`) ve yerel istemci fiyatı. Wiki modülü salt veri olarak ayrıştırılır. Fiyatlar altı saat önbellekte kalır, kaynak dipnotta gösterilir; koridor farkı aynı roldeki kırmızı toplam eksi mavi toplam (cepteki/harcanmamış altın YOK → arayüzde 'tahmin' yazar); `goldCompare(analiz, adFn)` hat eşleşmesini `analyzeLive` rollerinden alır (rol tahminse `guessed`). `lolGoldHtml()` (CSP'li, yalnız textContent), `createTabWatcher()` (tek sabit PowerShell süreci `TAB_PS`, `GetAsyncKeyState(9)` yoklar, stdout 'D'/'U'; yalnız Windows; tuş kaydı/kanca/ağ yok). Pencere `app/desktop/app.js` `startGold()`: 5 sn'de bir `lol:gold` bakar. Maç boyunca saydam, tıklama almayan pencere hazır kalır. Tab'a basış ve bırakışta `lol:gold:visibility` ile içerik animasyonsuz gösterilir veya gizlenir. Basışta hazır altın verisi gönderilir. Maç bitince pencere kapanır. Ayar varsayılan AÇIK (Blitz → Eşleşme kartındaki 'Tab'a basılı tutunca…' kutusu). Yalnız Borderless/Pencereli oyunda görünür. Düşman büyü/ulti sayacı veya durum tetikli uyarı YOK. Testler: `lol-host.cjs` (altın + izleyici), `ui-overlay.mjs`, `ui-lol.mjs`.
Arayüz (`kovanLol`): 6 sekme (aşağıdaki Blitz görünümü notuna bak); kendi teması `#app-lolcounter.lg` / `.lg-*` CSS; yardımcılar `h() put() icon() champIc() emblem() cropAlpha() dropdown() acWrap() cpToggle() compCard() drawSelect() drawLive() goalText() KT()`.
- **Blitz görünümü (claude-b-blitz-arayuz)**: kullanıcı Blitz.gg ekran görüntülerine 1'e 1 istedi. Sekmeler: Genel bakış, Şampiyon havuzu, LP geçmişi, Canlı maç, Birlikte oynadıklarım, Karşı seçim (+ gizli `player` paneli). Eşleşme kartı `.bz-match`, derece `.bz-rank`, kuyruk satırları `#lg-q-flex/aram/normal`, havuz `#lg-pool .bz-tile[data-champ]` (host `lol:stats` artık `roleChamps`: rol başına şampiyon + bilinen `attrLp` toplamı), LP grafiği `bzChart` (`#lg-chart`, nokta başına kademe rengi, `#lg-lpq` açılır liste; nokta = kayıt/snapshot, maç değil). Sekmeye özel arka plan: sabit `.lg-bg` içinde `.lg-sc.sc-<sekme>` sahneleri (`paintScene`, özgün prosedürel SVG `artSvg`, Riot görseli YOK; 'Arayüz animasyonları' kapalıyken durur). Reklam/premium kutusu YOK. Tarih biçimi AA/GG; derece kademesi rakamla (Altın 2).
- **Arayüz ölçeği**: Ayarlar > Arayüz ölçeği (%50–%200, özel değer dahil, `kovan.scale`); `window.KovanScale.get/set`; Electron'da preload `uiZoom` (`webFrame.setZoomFactor`), tarayıcıda `documentElement.style.zoom`.
Rün önerisi zinciri (`lol:runes:suggest`, sırayla): (1) dış veri adresi / counterpick.lol (`fetchExt`; `cpMatchup` önce ben-vs-rakip, yoksa rakip-vs-ben → oran 100−x, rün YOK, `approx`; rünler `/lol/rune/<id>` görsellerinden, yoksa 'Runes' bölümündeki metinden — ad ya da 'Rune <id>', adlar en_US `runesReforged` → `buildRuneNames`/`cpRunesFromText`), (2) kendi maç geçmişin (`normMatch` artık `runes` saklar, `lol:sync` eski tam maçlara geriye dönük doldurur; `histRunes`: eşleşme ≥2 maç, yoksa şampiyon+hat ≥3, Wilson), (3) istemcinin önerilen rün sayfası (`lcuRecRunes`, LCU_OK'a yalnız GET kalıbı eklendi; uç nokta belgesiz). Yanıtta `src`, `hist`, `tried[{src,state}]`; arayüz kaynak rozeti + 'neden bulunamadı' listesi gösterir (`srcLine`/`why`).

Oyuncu arama (`lol:player:search` / `lol:player:view` / `lol:friends`, sekme 'Oyuncu ara' = `drawPlayer`): Riot Kimliği (`parsePlayerQuery`, Ad#ETİKET) ya da arkadaş listesinden (`parseFriends`) seçilen puuid için LCU'dan YALNIZ GET: `alias/lookup` (yedek `summoners?name=`), `summoners-by-puuid-cached`, `ranked-stats/<puuid>`, `products/lol/<puuid>/matches` (40 maç, ilk 10 için ayrıntı), `lol-chat/v1/friends` — hepsi `LCU_OK`'ta kesin kalıplarla. Sonuç YALNIZ bellekte (`playerCache`, 10 dk, en çok 6; diske yazılmaz, testle doğrulanır); aynı `overview/champStats/roleStats/partnerStats` hesapları (`playerView`). Profilin ve maçların içeriği diske yazılmaz. Sadece derece örnekleri özetlenmiş oyuncu kimliğiyle yerelde tutulur. İki örnek arasında tek dereceli maç ve G/M değişimi doğrulandığında kartta LP farkı gösterilir. Arayüzde `rankCard(…, idp)` kimlik öneki parametresi var (çift id olmasın).

**Arkadaşlarım** listesinin son başarılı okuması `lolcounter.json` içinde yerelde tutulur. Kayıt, hesabın Riot Kimliğini, tarihi ve en çok 200 arkadaşın kimliğini ve simgesini içerir. İstemci kapalıyken panel kayıt tarihini gösterir ve seçilen arkadaşın profilini Riot Kimliğiyle resmi Riot API üzerinden açar. Yapılandırılan Riot Kimliği değişirse başka hesabın listesi gizlenir. League verilerini silme işlemi arkadaş listesini de siler.

**Başka oyuncunun profilini sekmelerle gezme** (`st.other`, `markTabs`, `enterOther/dropOther/backToMe`, `otherView`, `refreshOther`): başarılı oyuncu aramasında üst başlık (`drawHero`) o oyuncuyu gösterir, sağda `#lg-back-me` ('Kendi profilime dön') çıkar; sekmeler kendi profildeki gibi çalışır: Genel bakış (= gizli `player` paneli), Şampiyon havuzu (`playerView.roleChamps`), LP geçmişi (host `lol:player:lp`: yerelde özet kimlikle tutulan derece örnekleri, kendi `lol:lp` ile aynı şekil; kayıt oyuncuyu ilk okuduğun andan başlar), Birlikte oynadıkları (`playerView.partners`). Yalnız kendime ait 'Canlı maç' ve 'Karşı seçim' sekmeleri gizlenir (`SELF_ONLY`). Arama bulunamazsa ya da süre dolarsa başlık/sekmeler kendi profile döner; önbellek (10 dk) dolduysa sekmeler 'Yeniden oku' gösterir. Testler: `ui-lol.mjs` (başka oyuncu blokları), `lol-host.cjs` (`lol:player:lp`, `roleChamps`).

Yapılmayanlar: maç kartında büyü/rün gösterimi (büyü kimliği→ad eşlemesi gerek), diğer kategorilerin kendi teması.
**Gerçekte hiç denenmedi**: gerçek Windows, gerçek League istemcisi/rün uç noktaları (belgesiz, bellekten), gerçek counterpick.lol HTML'i, gerçek Meraki/CommunityDragon indirmesi (yol WebFetch ile görüldü; sandbox kabuğundan ağ yok).

## PE Inspector, Jar Inspector, Startup / Persistence Scanner (Kovan 1.1.8)
- **PE Inspector** (Güvenlik, `peinspect`): motor `src/engine/111-peinspect.js` → `api.peInspect(u8, name)`; başlık, bölüm entropisi/izinleri, import/export, kaynaklar, TLS, PDB, Rich header, paketleme göstergesi, API yetenek kümeleri (`pei_*` bulguları). Puanı motor HESAPLAMAZ: panel (`secToolsUI` → `shell('peinspect')`) StatScan `scanFile` 0–100 puanını gösterir. Test: `tools/test/peinspect.mjs` (sentetik PE).
- **Jar Inspector** (Minecraft, `jarinspect`): motor `src/engine/112-jarinspect.js` → `api.jarInspect`; plugin.yml/paper-plugin.yml/bungee.yml, fabric/quilt.mod.json, mods.toml/neoforge.mods.toml, mcmod.info, velocity, sponge tanımlayıcıları (küçük YAML/TOML alt kümesi ayrıştırıcıları), bağımlılıklar, manifest (agent), gömülü jar, `.class` gizleme, sınıf bayt kodundan şüpheli API (exec/defineClass/ağ/setOp/oturum belirteci) ve dize kalıpları (webhook, stealer yolları…). Puan yine `scanFile`. Test: `tools/test/jarinspect.mjs` (javac varsa gerçek sınıflarla).
- **Jar Inspector toplu tarama (Kovan 1.1.9)**: `secToolsUI` içinde `jarBatchUI()` (jarinspect panelinde, tek dosya bırakma alanının altında). `#ji-batch-dir` (webkitdirectory) / `#ji-batch-files` / çoklu dosya bırakma; her jar sırayla `scan` (normal) + `jarInspect`, en çok 300 jar, jar başı 64 MB. Tablo: puan, tür/kimlik, bulgu sayıları, EKSİK zorunlu bağımlılık (yalnız seçilen jar'lar arasında; `fabric-api` varsa `fabric-*` alt modülleri sağlanmış sayılır), aynı kimlikle YİNELENEN mod; sıralama + CSV + 'Ayrıntı' (tek jar incelemesini açar). Yeni motor/host kodu yok, salt okunur. Test: `ui-inspectors.mjs` ('toplu:' kontrolleri).
- **Startup / Persistence Scanner** (Windows, `startup`, yalnız masaüstü, SALT OKUNUR): `host.js` `STARTMOD` (GAMEMOD'dan önce) — Run/RunOnce, Winlogon, AppInit_DLLs, IFEO, başlangıç klasörleri, zamanlanmış görevler, hizmetler, WMI; PowerShell betikleri `#STARTUP:<bölüm>` işaretli (testte sahte `run` buna göre yanıt verir); `parseCommand` + `scoreEntry` sezgisel puan; imza `Get-AuthenticodeSignature`. Handlerlar `startup:scan`, `startup:reveal` (yalnız son taramadaki yol). Silme/kapatma YOK (testte kaynak taranır). Preload `startupScan/startupReveal`; arayüz `secToolsUI` içinde `startupUI()`. Test: `tools/test/startup-host.cjs`, arayüz: `tools/test/ui-inspectors.mjs`.
- Test sayıları: `ui-shell` artık 28 araç (8,5,1,7,2,1,1,3). `ui-conv` bu değişiklikten bağımsız olarak `#home-pin-select` zaman aşımıyla düşüyor (taban sürümde de).

## Güvenlik araçları: İmza / Paketleyici / IOC (`src/engine/104-sectools.js` + `secToolsUI`)
- Motor: `sigAudit(u8,name,opts)` (Authenticode: mini-DER, PKCS#7, sertifika alanları, RSA imza matematiği WebCrypto ile, zincir bağlantıları, EKU/süre/zayıf özet, zaman damgası, yayıncı taklidi `SIG_BRANDS`, iptal adresleri YALNIZ listelenir), `packAudit` (bölüm entropisi/RWX/ad, `PK_SIGS` iz listesi, Java `.jar` kontrolleri `PK_JAR`), `sigBrandMatch`. `api`'ye export edilir; `node tools/inject.mjs` ile içeri yerleşir.
- Arayüz: `StatScan.html` içinde `/*#ui-sectools*/` (IIFE), `/*#css-sectools*/`, `#app-imza|paketleyici|ioc`, `/*#en-sectools*/`. IOC aracı mevcut `scanFile('deep')` + `iocTree/iocExport` kullanır; zararlılık puanı (/100) StatScan'den gelir.
- SINIRLAR (arayüzde de yazılı): Windows kök deposu yok, CRL/OCSP sorgulanmaz, çalınmış sertifika listesi yok, ECDSA matematiği doğrulanmaz (RSA yalnız), sonuçlar sezgisel, dosya çalıştırılmaz, ağ yok. Motor bulgu metni Türkçe (EN yalnız arayüz kabuğu).
- Testler: `node tools/test/ui-sectools.mjs` (sentetik örnekleri `tools/test/gen/build_sig.py` ve `build_packsec.py` üretir; python3 + cryptography gerekir, yoksa ATLAR).

## Gizlenmiş stealer profili (`src/engine/106-stealthpe.js`, `peStealth`)
- Neden: Lumma gibi bilgi çalıcılar dizeleri yığına şifreli yazıp çalışırken MBA (and/or/not/add/sub kimlikleriyle gizlenmiş aritmetik) ile çözer, API'leri gizli çözer, koda NOP kızakları koyar. Dizeye/import'a bakan kurallar bunlarda 0 veriyordu (gerçek bir Lumma örneğinde doğrulandı, 0 → 69). Statiktir, dosya çalıştırılmaz; yalnız bayt kalıpları ve import adları.
- `analyzePE` (StatScan.html) `pe_noimp`'tan hemen sonra `peStealth(u8, p, apis, info)` çağırır (try/catch içinde; hata taramayı durdurmaz). .NET (`p.clr`) atlanır. Çalıştırılabilir bölümlerde en çok 6 MB taranır.
- Sinyaller (hepsi `heuristic`): `pe_stl_mba` (yığın tamponundan `movzx r32, byte [esp+idx+d8]` → araya ≥3 and/or/not → aynı adrese `mov [..], r8`; ≥6 döngü; +18 puan ≥40 döngü, yoksa +14), `pe_stl_nop` (≥100 adet 8+ baytlık 0x90 dizisi, +6), `pe_stl_hidden` (kod ≥100 KB, import ≤80, LoadLibrary/GetProcAddress/GetModuleHandle yok, ağ API'si yok, +10; 'gizli çözümleme' ÇIKARIMDIR), `pe_stl_caps` (ekran BitBlt + pano + WMI/COM + disk boyutu sorgusundan ≥3'ü, ağ import'u yok, +10). Birleşik `pe_stl_profile` (+25): ≥3 sinyal ve bunlardan biri MBA veya gizli API ise. Hiçbiri aile adı koymaz, "davranış profili eşleşmesi" der.
- Kayıt yerleri: yanlış-pozitif açıklaması (FP notları sözlüğü, `pe_fewimp` yanında), MITRE eşlemesi (`pe_dynapi` yanında), `HEUR_IDS`, `blindSpots` (kör nokta kutuları).
- Ölçüm: bu makinedeki 72 temiz PE'de (en büyüğü 5,4 MB; Go/MSVC/Rust yardımcıları, jansi, clipboardy dahil) `pe_stl_*` 0 kez tetiklendi; gerçek örnekte 0 → 69. Eşikler tek örnekten ve küçük bir temiz kümeden seçildi; daha büyük bir temiz küme (Electron, oyun, ticari exe) ile yeniden ölçülmeli. Korumalı (VMProtect/Themida) ticari exe'lerde MBA ve NOP sinyalleri çıkabilir.
- Test: `node tools/test/stealthpe.mjs` (sentetik ZARARSIZ PE'ler: tam profil, temiz, yalnız NOP, mantıksız bayt döngüsü, yalnız yetenek, bozuk MZ; `STEALTH_SAMPLE=<yol>` ile yerel gerçek örnek). Gerçek zararlı örnek depoya KONMAZ.

## Klasör izleme + Tarama geçmişi (`createWatcher` host.js, `watchInit`/`HIST`/`historyInit` StatScan.html)
- **Tekrar bildirim hatası (kök neden, koddan çıkarım):** izleyicinin `seen` kaydı yalnız bellekteydi ve yol+boyut+mtime'a bağlıydı; antivirüs/bulut eşitleme mtime'ı değiştirince veya uygulama yeniden başlayınca aynı dosya yeniden taranıp bildirim atıyordu. Gerçek Windows'ta DOĞRULANMADI.
- **Düzeltme:** `take()` dosyayı okuyunca SHA-256 hesaplar; geçmişte AYNI içerik ve skoru olan kayıt varsa `{dup:true}` döner (baytlar gönderilmez) → arayüz taramaz/bildirmez (`watchInit` `it.dup` → `continue`), host günlüğe "daha önce taranmış" yazar, sayaç artar. İçerik değişirse (veya geçmiş silinirse) yeniden taranır. Skoru olmayan kayıt (atlandı/okunamadı/taranamadı) tekilleştirmeyi tetiklemez.
- **İkinci koruma:** `watch:notify` aynı başlık+metni 10 dk içinde bastırır (`recentNotes`).
- **Kalıcı geçmiş:** `userData/tarama-gecmisi.json` (`deps.historyPath`, app.js; atomik yazım, 0600, en çok 2000 satır, bozuk dosya boş başlar). Tek satır = tek içerik (anahtar SHA-256; yoksa ad+boyut): `count`, `first/last`, `src` (watch/manual), skor, karar, ilk 3 bulgu başlığı, `alert`, `notified`. Dosya içeriği saklanmaz.
- **Kanallar:** `history:add/list/clear` (+ preload `historyAdd/historyList/historyClear`); `list` {q, filter all|alert|watch|manual, offset, limit≤200}; `clear` host onayı ister.
- **Arayüz:** "Geçmiş" sekmesi (`#view-history`; arama, süzgeç, Ayrıntı = tam SHA-256/klasör/ilk-son görülme/bulgular, "Daha fazla göster", 3 sn'de bir otomatik yenileme yalnız görünürken). `HIST` yardımcısı: masaüstünde host, tarayıcıda localStorage `statscan.history` (son 300). Elle tarama (`scanFile` sonrası) ve izleme taraması geçmişe yazılır. Dar ekranda (≤600 px) sekmeler kendi satırına geçer.
- Testler: `watch.cjs` (+~22: dup, kalıcılık, süzgeç/sayfalama, temizleme, bozuk dosya, bildirim bastırma), yeni `ui-history.mjs` (gerçek host + gerçek klasör izleme; mtime 3 kez değişse de ikinci bildirim gelmez, yeniden başlatma, 390 px, tarayıcı yedeği).

## Minecraft Mod ve Plugin Uyumluluk Denetçisi

- Minecraft kategorisi → Uyumluluk Denetçisi (#/mccompat). Klasörün kökündeki JAR’ları veya seçilen JAR’ları yerelde okur. Hedef yükleyici, Minecraft ve Java sürümü kullanıcıdan gelir. Mod hedeflerinde istemci/sunucu filtresi ve isteğe bağlı yükleyici sürümü vardır.
- Motor: src/engine/107-mccompat.js (mcCheckCompatibility), arşiv için mzRead/mzData ve Java sınıf başlığı için mmMajor kullanır. Fabric, Quilt, Forge, NeoForge, Bukkit ve Paper bildirimleri desteklenir. Zorunlu bağımlılıklar, takma adlar, bildirilen gömülü JAR’lar ve üst düzey çift kimlikler incelenir.
- En fazla 500 JAR, arşiv başına 128 MiB. Karmaşık sürüm ifadeleri, kısmi okumalar ve çalışma zamanında doğrulanması gereken uyumluluk raporda ayrı tutulur. Dosyalar çalıştırılmaz, değiştirilmez veya yüklenmez.
- Test: node tools/test/mccompat.mjs.

## İnternet / QR Kutusu

- Ana sayfa ve İnternet kategorisindeki QR Kutusu, PNG, JPG, WebP veya BMP içindeki ilk tanınan QR kodunu cihazda okur. Dosya seçimi, sürükle-bırak ve görsel yapıştırma desteklenir. İçerik metin olarak gösterilir ve kullanıcı isterse kopyalanır.
- Metin, HTTP(S) bağlantısı ve Wi-Fi için PNG üretir. WPA/WPA2, WEP, şifresiz ve gizli ağ seçenekleri vardır. Wi-Fi alanları ZXing'in WIFI biçimine uygun olarak kaçışlanır.
- Motor `src/engine/109-qr.js` içinde yer alır. Paket için hazırlık klasörüne `npm install --prefix <klasör> jsqr@1.4.0 qrcode@1.5.4 esbuild@0.28.1` ile bağımlılıkları kur. Ardından `node tools/vendor-qr.cjs <klasör>` ve `node tools/inject.mjs` çalıştır. Test: `node tools/test/qr-box.mjs`.

## Araç sayfalarının genişliği

- `.kv` sayfaları kullanılabilir çalışma alanını doldurur. OCR'de görsel ve düzenlenebilir metin, QR Kutusu'nda okuma ve üretme panelleri geniş alanda yan yana, dar alanda alt alta yerleşir.
- Test: `node tools/test/ui-tool-layout.mjs` araç ve kategori sayfalarını 1920, 1024 ve 390 pikselde kontrol eder.

## Minecraft Mod & Plugin Creator

- Minecraft kategorisindeki `#/mccreator` aracı seçilen hazır özellikleri yerel Java şablonlarıyla birleştirir. Özellikler kutulardan veya `ev ekle` gibi listelenen komutlarla seçilir. Paper, Purpur, Fabric ve Forge için Minecraft 1.20.1 ve 1.21.1 profilleri vardır.
- `mc-creator-presets.js` karşılama mesajını, oyuncuya özel ev kaydını ve yönetici iyileştirme komutunu üretir. `mc-creator.js` proje ayarlarını doğrular, Gradle dosyalarını hazırlar ve projeleri `kovan-minecraft-creator/projects.json` dosyasına kaydeder. Daha önce üretilen kaynaklar açılabilir, dışa aktarılabilir ve derlenebilir.
- Kaynak ZIP’i indirilebilir. Windows’ta `mc-creator-build.js` doğrulanmış Java ve Gradle dağıtımlarıyla bir geçici klasörde JAR derler.
- `node tools/test/mc-creator.cjs` şablon üretimini, revizyonları ve eski kayıtların yüklenmesini kontrol eder. `KOVAN_TEST_TOOLS` ayarlandığında gerçek JAR derlemelerini çalıştırır. `ui-mc-creator.mjs` kategori, form, revizyon ve indirme akışını kontrol eder.

## Minecraft / Sunucu Yöneticisi

- Yönetici seçilen kökte her sunucu için ayrı klasör oluşturur. Varsayılan kök masaüstündeki Worlds klasörüdür. Kurulum düğmesi EULA kabulünü içerir. Sunucu çalıştırması kendi bilgisayarında, varsayılan olarak loopback üzerinden yapılır. Yerel ağ seçeneği sunucunun yerel IP üzerinden dinlemesini sağlar.
- `app/desktop/mc-server-catalog.js` Vanilla, Paper, Purpur, Fabric, Forge, NeoForge ve Quilt kataloglarını ve resmi indirmeleri çözümler. `mc-server-manager.js` uygun Java seçimini, Corretto veya Temurin indirmesini, profil ve başlangıç dosyalarını ve Java süreç yaşam döngüsünü yönetir.
- Başlat, yeniden başlat ve kurulum yeşil, durdurma ve silme kırmızıdır. Yeniden başlatma açık süreci dünyayı kaydederek kapatır ve başarıyla çıktıktan sonra aynı profili açar. Kapalı sunucunun klasörü kullanıcı onayıyla Windows Geri Dönüşüm Kutusu’na taşınır. Test: `node tools/test/mc-server-manager.mjs`.

## Uygulama içi uyarılar

- `app/desktop/app.js` bildirim, hata ve onayları `preload.js` üzerinden ana Kovan penceresine gönderir. `StatScan.html` bunları temayla uyumlu ortak pencerede sırayla gösterir. Ayrıcalıklı işlemlerin onayı ana süreçte beklenir. Pencere kapanır veya yeniden yüklenirse bekleyen onaylar iptal edilir.

## Satranç Analizi

- Windows aracı, yerleşik sahip kurulum kimliğine açıktır. `desktop/chess-overlay.js` ekran görüntüsünden tahta alanını ve yönünü otomatik bulur. `chess-board.js`, düz renklerin yanında dokulu veya sıkıştırılmış görüntülerde karelerin parlaklık gruplarını karşılaştırır. Satranç takibi başlangıç diziliminden tema taşlarının şeklini öğrenir. İki tahta görünüyorsa seçim yapmadan bekler. Doğrulanmış tahtanın alanı yaklaşık 500 ms arayla, yeniden okumada yaklaşık 1 sn arayla bellek içinde kırpılır. Oyunun üstüne tıklamaları geçiren bir hamle oku çizer. Analiz yereldir ve ekran kareleri kaydedilmez.
- `desktop/chess-tracker.js` başlangıç taşlarından görünüm şablonlarını oluşturur ve yasal hamleleri izler. Açılışta yasal hamlelerden, maç ortasında varsayılan taş setinin şekil profillerinden ve son hamle vurgusundan konumu okuyabilir. Maç ortasında aynı konumu iki karede doğrular. Takip sırasında birden fazla kare kaybolursa son bilinen konumdan en çok dört yarım hamle ilerideki yasal konumlar taranır. Hamle zinciriyle eşleşme bulunamazsa renk ve şekil ile taşları, son hamle vurgusuyla sırayı okur. Arka arkaya iki karede aynı konum görülürse yeni konumdan devam eder. Doğrudan konum kurtarmada rok hakkı varsayılmaz. Tahta ve taş teması, boyut ve konum oturum boyunca sabit kalmalı. Stockfish ve chess.js bir kez indirilir, SHA-256 ile doğrulanır. Stockfish kaynak kodu: https://github.com/nmrugg/stockfish.js/releases/tag/v19.0.1
- Rakip tahmini bir veya üç Stockfish çizgisini listede ve tahtada numaralı yarı saydam oklarla gösterir. Görüntü analizi okların kapattığı pikselleri atlar. Otomatik oynama, tespit edilen tahta ön plandayken pencereye bağlanır. İmleç iki tıklama noktasına Bézier eğrisiyle ilerler. Varsayılan konuma göre bekleme, yasal hamle sayısı, taktik hamleler ve Stockfish’in son derinliklerdeki tercih değişimleriyle süre aralığı seçer. En zor aralık 17–20 sn, sabit süre seçeneği ise 0–10 sn. Kalan süre durum satırında görünür. Süre ana ok göründükten sonra sayılır. Süre dolunca hamle yalnız güncel konumu doğrulayan bir ekran okumasında oynanır. F9 oturumu durdurur. Terfi seçimi kullanıcıda kalır. Otomatik bot rövanşı isteğe bağlıdır. Windows erişilebilirlik ağacından ön plandaki tarayıcının Chess.com bot sayfasında olduğunu ve sonuç düğmesini doğrular. Varsa 10 dk düğmesini, aksi durumda Rövanş düğmesini etkinleştirir. Tahta takibi yeni açılış konumu bulununca sürer.
- Ayarlar içindeki Hamle gücü kaydırıcısı ana hamle önerisini %0–100 aralığında ayarlar. Varsayılan %100, Stockfish Skill Level 20 ile en iyi hamleyi kullanır. Otomatik oynama %100 altında tam güçte ilk üç yasal hamleyi alır ve güç oranı yükseldikçe ilk sıraya daha fazla seçim ağırlığı verir. Rakip tahminleri tam güçte hesaplanır.
- `desktop/chess-insights.js` önerilen hamlenin Stockfish mat skorunu ve rakibin alış hamlelerine karşı bulunan tuzakları işler. En iyi savunma ile en çok dört olası alış ayrı aranır. Kartlar tahtanın solunda, orası dar olduğunda sağda gösterilir. Hamle açıklaması doğrulanabilen taktikleri ve motor çizgisini kullanır. Tehdit kartı mevcut taktik tehlikeyi veya öneri sonrasındaki rakip cevabını açıkça belirtir. Kartlar tıklamaları geçirir ve konum değiştiğinde gizlenir.

## Windows / Açık Dosyayı Kim Tutuyor?

- Dosya masaüstü seçim penceresinde seçilir, ardından aynı yol yeniden sorgulanabilir. `file-holder.ps1`, Windows Restart Manager ile uygulama ve hizmetleri sorgular. Liste uygulama adı, PID ve varsa hizmet adını içerir. Program kapatma veya yeniden başlatma işlevi yoktur.
- Test: `node tools/test/file-holder.mjs` ayrı bir Windows işleminin açık tuttuğu dosyayı bulur ve dosya bırakılınca listeyi yeniden denetler.

## Utility / Ekran Görüntüsü Arşivi

- `#/screenshot-archive` Windows'ta Resimler klasörünün `Screenshots` altındaki PNG ve JPEG dosyalarını en yeni önce listeler. Görünürken dört saniyede bir yenilenir ve küçük resimleri ihtiyaç duydukça yükler.
- `app/desktop/screenshot-archive.js` dosyaları yalnız bu klasörde tarar. Önizleme ve işlemler dosya yolu yerine geçerli liste kimliğini kabul eder. Panoya kopyalama özgün resmi kullanır. Silme, yerel onaydan sonra Windows Geri Dönüşüm Kutusu’na taşır.
- Test: `node tools/test/screenshot-archive.mjs`.

## Utility / Translater

- `#/translater` ayrı bir araç olarak ekran görüntüsünü seçim, bırakma veya yapıştırma ile alır. Varsayılan hedef Türkçedir. Hedef İngilizce seçilebilir ve dil tercihi cihazda saklanır.
- Görsel mevcut OCR modülüyle okunur ve `ocr:translate` kanalı yalnızca çıkarılan metni yerel Kovan Asistanı modeline iletir. Kovan modeli yoksa aynı model yerel Ollama'da kullanılabilir. Web araması ve asistan hafızası kullanılmaz.
- Orijinal OCR metni düzenlenebilir ve tekrar çevrilebilir. Çeviri tamamlanamadığında kaynak metin gösterilmeye devam eder. Test: `node tools/test/translater.mjs`.

## Utility / Ekran Görüntüsü Sansürleyici

- `#/redact` dosya seçimi veya panodan yapıştırmayla görsel alır. Çizilen kutular özgün çözünürlükteki PNG’ye opak piksel olarak işlenir. Düzenleme yerel canvas’ta yapılır.
- Electron panoya yalnız düzenlenmiş PNG’yi yazar. `redact:copy` ana pencereyi, araç rotasını, PNG başlığını ve boyut sınırlarını doğrular.

## Belgeler / Photo Cropper

- `#/fotokirp` (Belgeler kategorisi) PNG, JPG, WebP veya BMP dosyasını seçim, bırakma veya Ctrl+V ile alır.
- İki seçim modu: **Serbest çiz** (varsayılan; fareyi basılı tutup bir şeyin etrafını çizersin, bırakınca şekil kapanır) ve **Kare** (dikdörtgen). Serbest seçimde dışı karartılır, çizgi kesikli çerçevedir; fare noktaları ≥2 px aralıkla toplanır (en çok 20000). Seçim geçerli olması için sınır kutusu ≥3 px ve çokgen alanı ≥16 px² olmalı; tek tıklama seçimi temizler.
- Çıktı parçası `pieceCanvas()` ile üretilir: serbest seçimde sınır kutusu boyutunda tuvale çokgen `clip()` ile çizilir, şeklin DIŞI SAYDAM kalır (PNG alfa). Önizleme tuvali damalı zemin gösterir.
- Ctrl+C veya "Panoya kopyala" seçili parçayı (seçim yoksa tüm görseli) PNG olarak panoya yazar. Enter / "Seçimi kırp" görseli seçime indirger (serbestte saydam dış); "Geri al" / Ctrl+Z önceki kırpmaya döner. Esc seçimi kaldırır. "PNG indir" aynı parçayı dosyaya kaydeder.
- Düzenleme yerel canvas'ta yapılır, ağ isteği yok. Electron'da pano yazımı Sansürleyici'nin `redact:copy` kanalını kullanır; `app.js` bu kanalda hem `#/redact` hem `#/fotokirp` rotasını kabul eder. Yeni host kodu yok.
- Sınırlar Sansürleyici ile aynı: 30 MB dosya, 8192 px kenar, 24 MP. Test: `node tools/test/ui-fotokirp.mjs`.

## Belgeler / Ekran Görüntüsünden Metin

- `#/ocr` ekranında PNG, JPG, WebP veya BMP dosyası seçilir, bırakılır ya da panodan yapıştırılır. Önizlemede sürüklenerek yalnız yazının olduğu bölge seçilebilir. Girdi sınırı 24 MiB. Arayüz iki PNG hazırlar: özgün görüntü ve küçük yazıları büyüten, kontrastı düzelten varyant. Tanınan metin düzenlenebilir ve kopyalanabilir.
- Electron `ocr:recognize` çağrısı yalnız üst çerçeveden çalışır. `app/desktop/screenshot-ocr.js`, tek eşzamanlı işi ve 90 saniyelik süre sınırını yönetir. `app/ocr` Tesseract.js 7.0.0 LSTM motorunu ve sabit bir tessdata_best revizyonuna ait Türkçe ve İngilizce modelleri taşır. Görsel, ağ isteği ve geçici dosya kullanılmadan worker içinde okunur.
- `tools/test/screenshot-ocr.mjs` arayüzden worker’a giden yolu ve üretilen ekran görüntülerindeki karakter doğruluğunu ölçer. Varlıkları yeniden üretmek için bir hazırlık klasörüne `npm install --prefix <klasör> tesseract.js@7.0.0 esbuild@0.28.1` ile bağımlılıkları kur, araçtaki model revizyonundan `eng.traineddata`, `tur.traineddata` ve `LICENSE` dosyalarını al, ardından `node tools/vendor-ocr.cjs <klasör>` çalıştır.

## Minecraft Çökme Raporu Okuyucu

- Ana sayfa ve Minecraft kategorisindeki `mccrash` kartı `.log` ve `.txt` dosyalarını seçim veya sürükle-bırak ile açar. 8 MiB sınırı vardır. UTF-8 ve BOM işaretli UTF-16 metinler cihazda okunur.
- `src/engine/108-mccrash.js` bilinen bağımlılık ve Java uyuşmazlığı ile mod referansı kalıplarını satır numarasıyla verir. Her başlıkta ilk 12 farklı satır gösterilir. Mod referansları inceleme ipucudur.
- Test: `node tools/test/mccrash.mjs`.

## Testler (`tools/test/`)
- Host: `node tools/test/lol-host.cjs` (sahte `deps.get/getBin/lcu/live/confirm`), `flow-host.cjs`, `game-host.cjs`, `mem-host.cjs`, `sys-host.cjs`, `access-host.cjs`, `compile-host.cjs`, `obf-host.cjs`, `srcobf.cjs` …
- Arayüz (Playwright, gerçek host koduna köprü): `node tools/test/ui-lol.mjs`, `ui-flow.mjs`, `ui-shell.mjs`, `ui-lang.mjs`, `ui-conv.mjs`, `ui-game.mjs`, `ui-mem.mjs` … Playwright yolu testlerde `/home/claude/.npm-global/lib/node_modules/`. Ekran görüntüsü: `SHOT=<klasör> node tools/test/ui-lol.mjs`.
- HTML değişince sözdizimi: her `<script>` bloğunu `new Function` ile dene (testler zaten sayfayı açar).
- Bilinen: `ui-fx` 'daralma animasyonlu' kararsız; `compile-native` paralel yükte kararsız; ioc/mc/methods/modes/pack/trust fixture dizini (ortam değişkeni) olmadan düşer; `ui-lol` 'bugün özeti' gece yarısından sonraki ilk saatlerde atlanır.

## XOR Çözücü

Güvenlik kategorisindeki `#/xorcozucu` rotası, `secToolsUI.shell()` üzerinden dosyayı `StatScan.xorRecover(bytes, optionalKey)` motoruna verir. Motor kaynağı `src/engine/105-xordec.js`; HTML'e `node tools/inject.mjs` ile girer. Veri yerelde kalır.

En fazla 16 MiB dosya ve beş katman incelenir. Motor tek baytlık XOR, artan ve dönen anahtarları dener. Tekrarlanan anahtarlarda ilk 2048 bayttan 2–64 baytlık dönemlerin Hamming mesafelerini karşılaştırır, en iyi on dönemi frekansla değerlendirir ve bilinen başlık kalıplarını sınar. PE için 65-256 baytlık anahtarlar sıfır dolgusundan tahmin edilir ve bölüm tablosu ile dosya sınırları doğrulanır. Entropi tek baytlık XOR'da değişmez. Metin puanı ve yapısal imzalar sezgiseldir. Gömülü arama ilk 2 MiB içinde tek baytlık XOR ile maskelenmiş sekize kadar yapısal imzayı bulur ve adayların tümünü otomatik çözer. Sonuçlar altta biçim, ofset, boyut ve anahtarla listelenir. Çıktı bir sonraki bulunan ofsete veya dosya sonuna kadar uzanır. Gömülü nesnenin gerçek sonu farklı olabilir. Her çıktı ancak kullanıcı indirmeyi onayladığında kaydedilir.

Base64/hex, gzip ve tek dosyalı ZIP katmanları açılabilir. JAR ve birden çok üyeli ZIP arşiv olarak korunur. PE/JAR çıktısında yerel `scanFile` çağrılır; `scoreBox` sonucu çözme güveninden ayrı gösterir. Önizleme 512 baytla sınırlıdır. Testler: `tools/test/xordec.cjs`, `tools/test/ui-xor.mjs`.

## Güvenlik kartlarının sırası

`app/StatScan.html` içindeki `enableSecurityCardOrder` Güvenlik kategorisinin kartlarını sürükleyerek veya Alt + Sol/Sağ ile sıralar. `kovan.security.cardOrder` anahtarında araç kimlikleri yerelde saklanır. Yeni araçlar sona eklenir.

## Ana sayfada Sabitlenenler

Ana sayfa araç seçicisinde normal Kovan araçları listelenir. Sabitlenenler kategori sayfalarıyla aynı araç kartını kullanır. Kart aracı açar, köşesindeki × sabitlemeyi kaldırır. Araç kimlikleri `kovan.home.pins` altında yerelde saklanır.

## Sürüm / paketleme (özet; ayrıntı CLAUDE.md)
- (ESKİ yol; yalnız tek seferlik geçiş paketi için) Yalnız TEK hesap, kullanıcı isteyince paketler; `private.pem` kullanıcıdadır (ek dosya yolundan okunur, repoya/diske kopyalanmaz). `node tools/make-ssu.mjs <sürüm> <pem> "<notlar>"`; sonra imza host.js `EMBEDDED_PUBKEY`'e karşı doğrulanır. Kovan etiketi `app/StatScan.html` içinde `KOVAN_VER` (+ `tools/test/ui-conv.mjs` sabitleri). Hotfix etiketi artırmaz; yeni özellik artırır. `main`'e yalnız fast-forward, `--force` yok, onaysız merge yok.
- Mevcut: son (ve SON) `.ssu` paketi 5.0.25 = geçiş paketi, Kovan beta 0.1.22. Bundan sonra yayın = `main`'e push (depodan doğrudan güncelleme); `latest.json`/`.ssu`'ya dokunulmaz — bkz. CLAUDE.md.

## Çalışma düzeni
- 3 Claude hesabı aynı repoda çalışır (`claude-a`, `claude-b`, `claude-c` dalları); hafıza = `CLAUDE.md` günlüğü + git geçmişi + bu dosya. Başlamadan `git fetch` + `git log HEAD..origin/main`; bitince günlüğe bir satır yaz (ne yapıldı, ne DENENMEDİ).
- Kullanıcı Türkçe konuşur (Yiğit); dürüst ol: denenmeyeni "denenmedi" yaz, tahmini "tahmin" diye etiketle.


## Blitz: Riot API (istemci kapalıyken)
`host.js` LOLMOD içinde (`lcuSend`'den önce): kullanıcının KENDİ kişisel Riot anahtarı (`lolriot.json`, 0600, arayüze geri dönmez; preload yalnız `lolRiotGet/lolRiotSet`). `lol:sync` istemci yoksa ve anahtar+Riot Kimliği (Ad#ETİKET)+bölge varsa `riotSync()` çalıştırır: account-v1 → league-v4 (derece) → match-v5 (son 10 maç; `riotGame` maçı LCU biçimine çevirir, `normMatch` aynı yolu kullanır). En fazla 2 dakikada bir Riot'a gidilir (3 sn otomatik yenileme Riot'u yormaz); 429'da geri çekilir; 401'de anlaşılır hata. Yalnız `*.api.riotgames.com`, yalnız GET. Kişisel anahtar Riot kuralı gereği YALNIZ sahibinin kullanımı içindir (başkalarına dağıtılamaz). Test: `lol-host.cjs` (sahte Riot, 19 kontrol). Arayüz: `kovanLol` içinde `riotCard()` (hero altında açılır kart).
- **Blitz LP geçmişi hover animasyonu (`bzChart`):** fareyi grafik üstünde sağa/sola gezdirince `.bz-hd` kayan nokta ve kesikli kılavuz çizgisi imleci yumuşakça (rAF, %25 kolaylaştırma) izler; çizgi üzerinde iki nokta arasını ara değerler, yakın ±3 nokta mesafeye göre büyür (`style.transform`), etiket en yakın noktaya geçer. İmleç çıkınca her şey sıfırlanır, etiket son noktaya döner. `html[data-fx=off]` veya `prefers-reduced-motion: reduce` iken kayma yok, anında yapışır. Testler: `ui-lol.mjs` ('LP grafiği: imleç sağa gidince…', hareket serbest sayfada). Etiket (kademe/LP/tarih) de noktadan noktaya atlamaz: hedef konumu imleçteki kayan noktadan (`aim`) alınır, `easeLbl` ile %30 kolaylaştırılarak kayar ve LP sayısı (`dv`) sayılarak yuvarlanır (kademe değişince sayı anında yeni değere geçer); imleç çıkınca etiket aynı şekilde son noktaya süzülür (`glide`). Animasyon kapalı/hareket azaltmada `settle()` ile anında. Blitz 0.3.2.
- **Blitz maç kartı rozetleri:** `matchCard` içinde `bdg` — yalnız 10 oyuncunun sayısal alanları tamsa (`k,d,a,dmg,gold,vision`) ve remake değilse hesaplanır; `.bz-side` (LP etiketi + `.bz-badges`), en çok 3, sönük hap. Yeni rozet = EN sözlüğe de ekle. Blitz sürümü `MODULES.lolcounter.ver` (şimdi 0.2.0).

## .NET IL denetimi, tek dosya paketi, overlay kesme, .pyc fonksiyon analizi (`21-netil.js`, `22-bundle.js`, `23-pycode.js`)
- `21-netil.js` (`netIlAnalyze`, `20-dotnet.js` sonunda çağrılır): MethodDef gövdelerini opcode operand boyutlarıyla gezer (çalıştırma/yorumlama YOK), `call/callvirt/newobj` hedeflerini ve `ldstr` (#US) dizelerini çözer. Bulgular AYNI metot içinde birleşimlerle üretilir: `net_il_exfil` (tarayıcı/Discord/cüzdan/DPAPI + ağ), `net_il_keylog`, `net_il_avtamper`; gövdelerin >%30'u okunamazsa `net_il_garbled` (anti-tamper işareti). Tüm #US dizeleri (UTF-16, hizasız) ayrıca kural taramasından geçer. `20-dotnet.js` metaveri yardımcılarını `out.h` ile verir. Yapılmayanlar: C# decompile, veri akışı, ConfuserEx/Reactor çözme.
- `22-bundle.js`: `netBundleAnalyze` (.NET 3.x–9 single-file apphost: imza + başlık, v6+ Deflate girdileri `inflateRaw` ile açılır; yalnız UYGULAMA assembly'leri çocuk olarak taranır, framework atlanır; framework dışı native dosya `net_bundle_native`), `overlayCarve` (overlay'e eklenmiş SIKIŞTIRILMAMIŞ PE/ZIP'leri kesip tarar, en çok 4). `10-pe-ext.js`'te `peExtra` içinden çağrılır. Yapılmayanlar: NSIS/Inno/7z/RAR içine inme (LZMA/bzip2/RAR yok), Nuitka onefile (zstd), AutoIt (şifreli betik), NativeAOT/ReadyToRun.
- `23-pycode.js`: PyInstaller'dan çıkan `.pyc`'lerde marshal KOD NESNELERİNİ (3.8–3.13) okur (`pyMarshalRead(u8,pos,minor)`, `91-pack.js`'e 'c' türü eklendi) ve aynı fonksiyonda yetenek birleşimi arar: `pyc_exfil`, `pyc_keylog`, `pyc_avtamper`, `pyc_dyn`. Bu DECOMPILE değildir; bayt kodu yorumlanmaz. Desteklenmeyen sürümde `pyc_nofunc` (bilgi) çıkar; PyArmor/şifreli PYZ yine görünmez.
- Testler: `netil.mjs`, `netbundle.mjs`, `pycfunc.mjs` (sentetik, zararsız örnekler; `tools/test/gen/netbuild.mjs` gerçek derleyici olmadan .NET assembly üretir, `build_pyc.py` python3 ister). DİKKAT: `inject.mjs` `src/engine/00-evidence.js` içindeki `HEUR_IDS`/MITRE satırlarını HTML'e yazar; bu satırlar HTML ile eşit tutulmalı, yoksa mevcut bulguların `basis` değeri bozulur.

