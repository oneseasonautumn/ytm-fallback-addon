import { languages, translate, type Locale } from '../i18n';

const labels: Record<string, readonly [string, string, string, string, string]> = {
  '插件': ['外掛程式','Add-ons','アドオン','추가 기능','Alat tambah'],
  '本机插件': ['本機外掛程式','Installed add-ons','インストール済み','설치된 추가 기능','Alat tambah dipasang'],
  '安装、启用、停用和移除本机插件。': ['管理本機外掛程式。','Manage add-ons on this device.','この端末のアドオンを管理します。','이 기기의 추가 기능을 관리합니다.','Urus alat tambah pada peranti ini.'],
  '插件与设置保存在本机应用数据目录，不会随应用安装目录更新而覆盖。': ['設定保存在本機。','Your settings are stored on this device.','設定はこの端末に保存されます。','설정은 이 기기에 저장됩니다.','Tetapan disimpan pada peranti ini.'],
  '安装插件文件夹': ['安裝外掛程式資料夾','Install from folder','フォルダーから追加','폴더에서 설치','Pasang daripada folder'],
  '尚未安装插件': ['尚未安裝外掛程式','No add-ons installed','アドオンはありません','설치된 추가 기능 없음','Tiada alat tambah dipasang'],
  '选择包含 manifest.json 和入口脚本的插件文件夹。': ['選擇包含 manifest.json 的資料夾。','Choose a folder containing manifest.json and the add-on script.','manifest.json のあるフォルダーを選択します。','manifest.json이 있는 폴더를 선택하세요.','Pilih folder yang mengandungi manifest.json dan skrip alat tambah.'],
  '启用': ['啟用','Enable','有効にする','활성화','Aktifkan'],
  '停用': ['停用','Disable','無効にする','비활성화','Nyahaktifkan'],
  '请只安装可信的插件，修改后重启应用。': ['請只安裝可信的外掛程式，修改後重新啟動。','Add-ons run inside the app. Only install scripts you trust. Restart after changes.','信頼できるアドオンのみをインストールし、変更後に再起動してください。','신뢰할 수 있는 추가 기능만 설치하세요. 변경 후 다시 시작하세요.','Pasang skrip yang dipercayai sahaja. Mulakan semula selepas perubahan.'],
  '正在搜索匹配的 YouTube 视频…': ['正在搜尋相符的 YouTube 影片…','Searching for a matching YouTube upload…','一致する YouTube 動画を検索中…','일치하는 YouTube 동영상을 검색하는 중…','Mencari video YouTube yang sepadan…'],
};

export function addonText(locale: Locale, text: string) {
  const index = languages.findIndex(([id]) => id === locale) - 1;
  return index < 0 ? text : labels[text]?.[index] ?? translate(locale, text);
}
