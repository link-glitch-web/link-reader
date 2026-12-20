# Link 阅读 5.0 · 开源纯净版

**[下载安装包 → GitHub Releases](https://github.com/link-glitch-web/link-reader/releases/latest)**

在 Android 手机、平板和 Windows 电脑上阅读自己的书。无需注册，书架、进度和笔记保存在本机。

| Android | Windows x64 |
| --- | --- |
| 下载以 `.apk` 结尾的安装包 | 下载以 `.exe` 结尾的安装程序 |

纯净版使用独立的应用标识和数据目录。第一次打开时书架为空。换机前请导出备份，另存原书和自定义书源，核对恢复结果后再清理旧设备。

## 从第一本书开始

| 本地书架 | 找书与导入 | 我的 |
| :---: | :---: | :---: |
| ![本地书架](docs/images/shelf.png) | ![空书源引导](docs/images/discover.png) | ![主题与阅读工具](docs/images/account.png) |

截图取自桌面程序的手机尺寸视口，演示书名和文本由测试生成，安装包不附带书籍。

- **批量导入**　点书架的导入按钮，选择 TXT、EPUB、PDF、MOBI、AZW3、FB2 或 CBZ 文件。支持程度取决于排版和文件编码，仅用于无加密且有权阅读的文件。
- **按自己的习惯翻页**　平移、覆盖、仿真和连续滚动可选。宽屏横向双页，调整字号后重新分页。长篇文本的总页数会随排版校准。
- **分开设置界面与正文**　六套普通主题、四套个性装扮和九款默认书封。可以分别指定白天、夜间主题。
- **留下阅读记录**　划线、记笔记、导出 TXT，查看阅读时长和热力图。同一局域网可扫码配对、同步和传书。
- **自行添加来源**　进入「找书 → 书源管理」，选择自备的声明式 JSON，或输入可信 HTTPS 订阅或 OPDS 地址。没有书源也可正常阅读本地文件。

## 使用边界与隐私

本软件仅为本地文件和用户自定义书源的阅读工具，不内置书源、书籍或受版权保护的阅读内容，不提供书源下载、版权作品分发或访问控制绕过服务。请仅使用你拥有合法使用权的资料。第三方来源的内容、可用性和隐私政策由相应服务方负责。

搜索和下载会联系你启用的书源。在线查词可能向萌典发送选词，主动点击网页搜索会打开百度。仅在可信网络中开启局域网传书，勿公开配对码、个人书源、备份或签名文件。

## 从源码构建

使用 Node.js 24、pnpm 11。Android 另需 JDK 21 和与 `android/variables.gradle` 对应的 Android SDK，配置 ANDROID_HOME。Windows 安装器请在 Windows x64 环境构建。

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm desktop
pnpm package:win
pnpm android:debug
pnpm android:release
```

桌面安装器位于 `out/make/squirrel.windows/x64/`。Android 产物位于 `android/app/build/outputs/apk/`。Debug 使用本机调试签名。Release 默认输出未签名 APK，请使用 Android Studio 的 Generate Signed Bundle / APK 或 Android SDK 的 apksigner 在仓库外使用自己的密钥签名。后续升级须沿用相同证书。

## 许可

项目原创代码使用 [MIT](LICENSE)。第三方库、字典和环境声保留各自许可，见[第三方声明](app/public/THIRD-PARTY-NOTICES.txt)和[字典许可](app/public/dictionary-LICENSE.txt)。
