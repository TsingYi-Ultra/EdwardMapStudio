import type { Preview } from "./modules/vicArchive";
import { Dialog } from "./ui";
import { tr } from "./i18n";
import type { Model } from "./model";
import { moduleOf } from "./modules/catalog";

export function zipTarget(m: Model) {
  const vic = !!m.w.vic;
  const mod = moduleOf(m.w);
  const date = (m.start ?? m.w.starts[0]).date.slice(0, 3).join(".");
  return {
    vic,
    date,
    action: tr(vic ? "导出原版可用地图 ZIP" : "导出州历史 ZIP"),
    game: [
      tr(mod.title),
      mod.pack.version,
      "Steam " + m.w.pack?.steamBuild,
    ].join("　·　"),
    folders: vic ? tr("game 和 binaries") : tr("hoi4.exe 和 history"),
    path: vic ? "game/common/…" : "history/states/…",
    nested: vic ? "game/game/…" : "history/history/…",
  };
}

export function ZipGuide({ model }: { model: Model }) {
  const { vic, date, action, game, folders, path, nested } = zipTarget(model);
  return (
    <div className="archivePanel guide">
      <small>
        {game}　·　{date}
      </small>
      <p className="archiveHint">
        {tr(
          "只想分享图片？选「导出 PNG」。想在游戏里看到新边界？按下面六步操作。ZIP 不会自动安装。",
        )}
      </p>
      <ol>
        <li>
          <b>{tr("选开局，改归属")}</b>
          <p>
            {tr(
              vic
                ? "点「底图」选「1836 年开局」。在调色板里选接收国，用「省份」或「州」填色。可以转交一国的全部领土。每个省都要有接收国。"
                : "点「底图」选 1936 或 1939 年开局，填色依据选「所有权」。选接收国，用「省份」或「州」填色。只改一个省也可以。",
            )}
          </p>
          <p>
            {tr(
              "在调色板点「新建领地」，打开「领地与文字」。选择原版代码，或点「自创国家」，输入新代码和中文国名，点「创建国家」。至少填满一个省份。再点「编辑自创国家」可指定首都、上传国旗、填写领导人或导入 JSON。像素涂色、兵棋和线条不会进游戏。",
            )}
          </p>
        </li>
        <li>
          <b>{tr("保存工程，核对改动")}</b>
          <p>
            {tr(
              "按 Ctrl + S 保存 .ems。点左上角项目名，选「{0}」，也可直接点下方「预览导出」。核对开局、接收国和替换文件。",
              action,
            )}
          </p>
        </li>
        <li>
          <b>{tr("把 ZIP 存到桌面")}</b>
          <p>
            {tr(
              "点「选择位置并保存 ZIP」。保留旁边的 .zip.说明.txt，里面列出了要备份的文件。",
            )}
          </p>
        </li>
        <li>
          <b>{tr("退出游戏，备份原文件")}</b>
          <p>
            {tr(
              "在 Steam 库右击游戏，点「管理」→「浏览本地文件」。找到同时含有 {0} 的文件夹。核对版本和扩展，备份清单里的原件，保留目录结构。标为「新增」的文件无需备份。版本不符或原件缺失时请停下。",
              folders,
            )}
          </p>
        </li>
        <li>
          <b>{tr("解压后，确认文件放对了层级")}</b>
          <p>
            {tr(
              "右击 ZIP 选「全部解压」，目标选上一步的文件夹。删掉自动加上的同名子目录，确认备份完成后再允许替换。",
            )}
          </p>
          <p className="zipPaths">
            <span>
              {tr("正确")}　<code>{path}</code>
            </span>
            <span>
              {tr("多了一层")}　<code>{nested}</code>
            </span>
          </p>
        </li>
        <li>
          <b>{tr("禁用模组，新开战局")}</b>
          <p>
            {tr(
              "选择 {0} 开局，查看刚才改动的地区。旧存档可能保留原边界。",
              date,
            )}
          </p>
        </li>
      </ol>
      <p className="archiveHint">
        {tr(
          "恢复原版或换包前，先退出游戏，仅删除清单标明的新增文件，再按原路径放回备份。没有备份时可用 Steam 验证文件完整性，这会影响其他手动修改。",
        )}
      </p>
    </div>
  );
}

export function ZipPreview({
  target,
  prepared,
  exporting,
  close,
  guide,
  save,
}: {
  target: ReturnType<typeof zipTarget>;
  prepared?: Preview;
  exporting: boolean;
  close: () => void;
  guide: () => void;
  save: () => void;
}) {
  return (
    <Dialog title={target.action} close={exporting ? undefined : close}>
      <div className="archivePanel">
        <small>
          {target.game}　·　{target.date}
        </small>
        {!prepared ? (
          <p>{tr("正在核对开局、省份归属和替换文件…")}</p>
        ) : (
          <>
            <h3>{tr("写入游戏")}</h3>
            <p>{prepared.summary}</p>
            <div className="archiveRows">
              {[...prepared.notes, ...prepared.moves].map((t) => (
                <div key={t}>{t}</div>
              ))}
            </div>
            <small>
              {target.vic
                ? tr("人口按原图陆地面积估算。原州若消失，建筑转给主要接收国。")
                : tr("省份归属不同的州会自动拆分。请在游戏副本上测试。")}
              {tr(
                "自创国家会列在预览中。未分到整省的自创国家不会写入，空白底图未填部分沿用开局。",
              )}
            </small>
            <details>
              <summary>
                {tr("查看 {0} 个导出文件", prepared.files.length)}
              </summary>
              <div className="archiveRows">
                {prepared.files.map((f) => (
                  <div key={f}>{f}</div>
                ))}
              </div>
            </details>
            <h3>{tr("地图显示")}</h3>
            <small>{prepared.canvas}</small>
            <p className="archiveHint">
              {tr(
                "保存后请退出游戏并备份原件。把 ZIP 解压到同时含有 {0} 的目录，允许替换。禁用模组，新开 {1} 战局。",
                target.folders,
                target.date,
              )}
            </p>
          </>
        )}
      </div>
      <div className="row end">
        <button
          style={{ marginRight: "auto" }}
          disabled={exporting}
          onClick={guide}
        >
          {tr("ZIP 使用指南")}
        </button>
        <button disabled={exporting} onClick={close}>
          {tr("取消")}
        </button>
        <button
          className="primary"
          disabled={!prepared || exporting}
          aria-label={tr("选择位置并保存 ZIP")}
          onClick={save}
        >
          {tr("选择位置并保存 ZIP")}
        </button>
      </div>
    </Dialog>
  );
}
