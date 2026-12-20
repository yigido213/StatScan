Kovan - Windows 11 ust duzey sag tik menusu ("StatScan ile tara")
==================================================================
Kurulum
  1. Zip'i bir klasore cikar (kalici bir yer olmasi gerekmez; dosyalar kurulumda kopyalanir).
  2. install.ps1'e sag tikla > "PowerShell ile calistir". Kovan.exe'yi kendisi arar; bulamazsa:
       powershell -ExecutionPolicy Bypass -File .\install.ps1 -KovanExe "C:\...\Kovan.exe"
     (Betik imzasiz oldugu icin ExecutionPolicy engellerse yukaridaki komutu kullan.)
  3. Yonetici izni YALNIZ bir kez, imza sertifikasini "Guvenilen Kisiler"e eklemek icin sorulur.
  4. Gezgin yeniden baslar. Bir exe/dll/jar/zip/betik dosyasina sag tikla: "StatScan ile tara" ust menude gorunur.

Ne yapar
  - HKCU\Software\Kovan\StatScanMenu\ExePath = Kovan.exe yolu (yalniz bu kullanici).
  - %LOCALAPPDATA%\Kovan\ShellExt altina StatScanMenu.dll ve bos bir ornek exe kopyalar.
  - Imzali seyrek (sparse) MSIX paketini yalniz bu kullanici icin kaydeder.
  - Dosyayi calistirmaz ve okumaz; secili yolu "Kovan.exe --statscan-open <yol>" ile Kovan'a verir (Kovan dosyayi kendi dogrulayip tarar).

Kaldirma
  uninstall.ps1 (paket, dosyalar, HKCU degeri ve sertifika silinir).

Not: Kovan tasinir/yeniden kurulursa install.ps1'i -KovanExe ile tekrar calistir.
Bu paket Kovan'in otomatik guncelleme kanalindan GELMEZ (dll/msix tasinamaz); guncelleme gerekirse yeni zip verilir.
