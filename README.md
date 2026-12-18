# 四川大学 · 江安校区 | 数字校园三维漫游

基于 three.js / WebGL2 的四川大学江安校区程序化三维场景：依据 OpenStreetMap 开放地理数据与公开影像、竣工资料再创作，支持自由漫游、四时晨昏、自动导览，以及行人、巴士、飞鸟、喷泉等校园动态。

> 非四川大学官方项目，与学校官方无关；场景为程序化艺术重建，非测绘级成果。

![全景](docs/screenshots/overview.jpg)

| | |
|---|---|
| ![长桥与明远湖](docs/screenshots/longbridge.jpg) | ![水上报告厅](docs/screenshots/pavilion.jpg) |
| ![多学科交叉研究创新大楼](docs/screenshots/gjc.jpg) | ![青春广场快闪](docs/screenshots/qingchun-flashmob.jpg) |
| ![知识广场喷泉](docs/screenshots/knowledge-fountain.jpg) | ![体育馆夜景](docs/screenshots/gym-night.jpg) |

## 功能特性

- **校园重建**：约 2100 亩校园范围内 130+ 建筑体量、道路、水系、桥梁、绿地与 5400+ 棵树木程序化生成；15 处地标独立精细建模。
- **主要地标**：江安图书馆、第一教学楼 · 启明楼（含湖上的水上报告厅）、第一实验楼 · 启智楼、多学科交叉研究创新大楼（网安学院 · 空天学院）、明远楼、长桥、东校门、江安体育馆、未来游泳馆、不高山、青春广场、知识广场、明远湖等。
- **四时晨昏**：清晨 / 晴日 / 黄昏 / 夜景四预设，时间滑块，以及「时光流转」约一分钟自动走完一昼夜；夜间窗灯、路灯、萤火虫与星空。
- **校园动态**：263 名行人、44 名骑行者、11 名跑道跑者、2 辆环校穿梭巴士（含长桥拱坡起伏）、16 只水禽、26 只飞鸟、知识广场喷泉与夜间萤火虫。
- **触发事件**：点击地标 / 观景台时触发——飞鸟惊起（图书馆、明远湖、长桥、东校门等）、喷泉增高（知识广场）、广场快闪（青春广场）、跑道冲刺（体育馆 / 运动场）。
- **导览系统**：开场镜头与欢迎卡片；「认识江安」导览（30 秒看懂江安 + 地标快捷跳转）；11 站自动漫游；12 个预设观景点；可点击飞行的平面导览小地图。
- **摄影模式**：`H` 键隐藏全部界面，纯净出片。

![认识江安导览](docs/screenshots/guide.jpg)

## 快速开始

环境要求：Node.js 18+（开发时使用 Node 24）。

```bash
npm install
npm run dev      # 打开 http://127.0.0.1:5173/
npm run build    # 构建产物输出到 dist/
npm run preview  # 本地预览构建产物 http://127.0.0.1:4173/
```

Windows 下也可以直接双击 `启动江安校园漫游.bat`：自动检测依赖并启动本地服务、打开浏览器。

## 操作说明

| 操作 | 说明 |
|---|---|
| 左键拖拽 | 旋转视角 |
| 右键拖拽 | 平移视角 |
| 滚轮 / 双指 | 缩放远近 |
| 单击建筑 | 查看介绍（并触发对应动态事件） |
| 双击建筑 | 飞近查看 |
| 空格 | 开始 / 暂停自动漫游 |
| G | 认识江安 · 校园导览 |
| ← → | 切换观景点 |
| T | 切换光影时段 |
| L | 显示 / 隐藏标注 |
| H | 纯净摄影模式 |
| Esc | 退出摄影 / 关闭弹窗 |

## 项目结构

```
scu-jiangan-campus-3d/
├─ index.html             页面骨架与界面（工具栏、导览、欢迎卡、漫游字幕等）
├─ src/
│  ├─ main.js             入口：渲染循环、相机飞行、导览 / 漫游 / 光影 / 时段 UI 交互
│  ├─ config.js           时段、观景点、漫游站点、地标文案、快捷键
│  ├─ arch.js             程序化建筑构件（墙体、窗格、柱子、屋顶等）与几何合成
│  ├─ buildings.js        由 OSM 建筑轮廓生成 130+ 建筑
│  ├─ custom.js           15 处地标精细建模（图书馆、一教、水上报告厅、启智楼、明远楼…）
│  ├─ landmarks.js        长桥、不高山、校门、广场、雕塑等景观
│  ├─ ground.js           地面、湖岸、绿地与反射水面
│  ├─ roads.js            道路与桥梁
│  ├─ vegetation.js       5400+ 棵树木（InstancedMesh）
│  ├─ sports.js           运动场、跑道、球场
│  ├─ environment.js      天空、光照、昼夜系统与环境贴图
│  ├─ materials.js        材质库
│  ├─ textures.js         Canvas 手绘纹理
│  ├─ life.js             校园动态：行人 / 骑行 / 跑者 / 巴士 / 水禽 / 飞鸟 / 喷泉 / 萤火虫与触发事件
│  ├─ utils.js            通用工具
│  └─ styles.css          界面样式
├─ public/
│  ├─ data/campus.json    校园数据集（由 scripts/build_data.py 与 patch_v*.py 生成、修补）
│  └─ textures/           水面法线贴图（three.js 示例资源，MIT）
├─ scripts/
│  ├─ build_data.py       用 Overpass / Nominatim 等原始数据构建 campus.json
│  ├─ patch_v2.py / patch_v3.py / patch_v4.py  针对 campus.json 的数据修补脚本
│  └─ shot.mjs            Puppeteer 自动截图
├─ docs/screenshots/      README 预览图
├─ 启动江安校园漫游.bat    Windows 一键启动
├─ LICENSE                MIT
└─ package.json
```

## 数据来源与建模说明

- **地理数据**：建筑轮廓、道路、水系、绿地、运动场等来自 © OpenStreetMap contributors（ODbL 协议），经 `scripts/build_data.py` 转换到校园局部坐标系后存为 `public/data/campus.json`。该数据集属于 OSM 衍生数据库，同样按 ODbL 提供。
- **地标再创作**：江安图书馆、第一教学楼（启明楼）、水上报告厅、第一实验楼（启智楼）、明远楼、多学科交叉研究创新大楼、长桥、东校门等，参照校方公开影像、竣工环保验收公示与地图影像进行程序化再创作。
- **非测绘级**：所有建筑与景观为程序化几何近似，体量、尺寸与立面细节存在简化与演绎，不可作为测绘或工程依据。
- **未包含的原始素材**：检索阶段收集的第三方地图截图、网页快照与 PDF 等原始参考资料未随仓库分发；`npm run data` 需要自备 `reference/overpass.json` 等输入文件，日常开发直接使用已提交的 `public/data/campus.json` 即可。

## 开发脚本

```bash
npm run shot              # 对 12 个观景点自动截图（输出到 shots/）
npm run shot -- pavilion gjc   # 只截指定观景点
```

`npm run shot` 需要先启动 `npm run dev`，默认调用本机 Chrome（`C:/Program Files/Google/Chrome/Application/chrome.exe`），其他路径可通过环境变量 `CHROME_PATH` 指定。

浏览器控制台可用的调试钩子：

```js
__campus.snap('pavilion', 15.8)   // 跳转到观景点
__campus.cam([42, 15, 140], [72, 9, 97])  // 自由机位
__campus.trigger('knowledge')     // 触发事件：knowledge 喷泉 / qingchun 快闪 / gym 冲刺 / library 惊鸟
__campus.life()                   // 查看动态计数与计时器
__campus.guide(true)              // 打开「认识江安」
```

## 致谢与许可

- 代码以 [MIT License](LICENSE) 开源。
- 地图数据 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，遵循 ODbL 协议。
- 渲染引擎 [three.js](https://threejs.org/)（MIT）；`public/textures/waternormals.jpg` 来自 three.js 示例资源。
- 本场景为非官方作品，地标介绍文字整理自公开资料，仅供学习、展示与交流。
