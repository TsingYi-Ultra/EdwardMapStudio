import { tr, locale } from "./i18n";
import { Dialog, tools } from "./ui";
import { moduleOf } from "./modules/catalog";
import type { Model } from "./model";
type Close = { close: () => void };

// Match the bundled diagnostic without modifying scenario data.
export function dataNote(note: string) {
  const match =
    /^州 (\d+) 跨州指定省份 (\d+) 的控制方为 (\w+)（实际州 (\d+)）$/.exec(note);
  return match
    ? tr(
        "州 {0} 跨州指定省份 {1} 的控制方为 {2}（实际州 {3}）",
        ...match.slice(1),
      )
    : tr(note);
}

export function Shortcuts({ close }: Close) {
  return (
    <Dialog title="操作与快捷键" close={close}>
      <p>
        {tr(
          "使用滚轮在指针处缩放，按住中键或空格拖动画布。用吸管选中领地，点击「添加文字」后在领地上单击，即可编辑名称。",
        )}
      </p>
      <p>
        {tr(
          "默认按省份涂色，同一编号的岛屿会一起着色。「像素」可逐格修改，整省或整州重涂后可用撤销恢复细节。按 A 绘制进攻线，D 绘制防守线，S 放置战斗图标，U 编辑兵棋，按 Esc 取消。",
        )}
      </p>
      <div className="shortcuts">
        {[
          ...tools.map(([n, , k]) => [n, k]),
          ["编辑兵棋", "U"],
          ["切换重叠兵棋", "Alt + 单击"],
          ["像素、省份、州切换", "G"],
          ["光标移动与应用", "方向键 / 回车"],
          ["适应全图", "0"],
          ["预览", "F"],
          ["撤销与重做", "Ctrl + Z / Y"],
          ["取消操作", "Esc"],
        ].map(([n, k]) => (
          <div key={n}>
            {tr(n)}
            <kbd>{tr(k)}</kbd>
          </div>
        ))}
      </div>
      <p>
        {tr(
          "双击兵棋可改兵种、编制规模、大小和底色。框上方的标记为营 II、团 III、旅 X、师 XX。悬停可在底栏查看编制。",
        )}{" "}
        {tr(
          "兵棋大小可设为 1% 至 300%。可在框下添加海军陆战、山地或空降标记，勾选「指挥部 HQ」标出指挥单位。战斗图标也会随地图同比缩放。",
        )}
      </p>
    </Dialog>
  );
}
export function MapDetails({ model, close }: Close & { model: Model }) {
  const w = model.w,
    mod = moduleOf(w),
    language = locale();
  const landCount = w.kind.filter((k) => k === 1).length;
  return (
    <Dialog title="内置数据与字体" close={close}>
      <h3>
        {tr(mod.title)}　{mod.pack.version}
      </h3>
      <p>
        {w.w.toLocaleString(language)} × {w.h.toLocaleString(language)}{" "}
        {tr("像素　·")}　
        {(w.vic
          ? model.members.size
          : Object.keys(w.states).length
        ).toLocaleString(language)}{" "}
        {tr("个州　·")}　{landCount.toLocaleString(language)} {tr("个陆地省份")}
        {!w.vic && (
          <>
            　·　
            {(landCount + (w.fragments?.length ?? 0)).toLocaleString(
              language,
            )}{" "}
            {tr("片独立陆地")}
          </>
        )}
        {w.cityAtlas &&
          "　·　" +
            w.cityAtlas.cities.length.toLocaleString(language) +
            tr(" 个城市标记")}
      </p>
      <p className="path">
        {tr("数据集")}　{w.pack?.id}　{tr("·　格式")} {w.pack?.format}
      </p>
      <p>
        {w.vic
          ? tr(
              "1836 年开局按建州记录逐省读取归属。同州分治各自着色，附庸关系和整合状态不改变所有权。",
            )
          : tr(
              "开局依据书签、州历史与控制权指令生成。未加载模组或执行事件链，动态国名及占领显示可能与游戏内不同。",
            )}
      </p>
      <details>
        <summary>
          {tr("扩展配置与数据记录（{0} 条提示）", w.notes.length)}
        </summary>
        <small>{w.config.dlc.join("、")}</small>
        {w.notes.map((s) => (
          <p key={s}>{dataNote(s)}</p>
        ))}
      </details>
      <p>{tr("Anthropic Serif CJK Extension · v1.2.2-rare-cjk · 完整版")}</p>
      <div className="row end">
        <button className="primary" onClick={close}>
          {tr("完成")}
        </button>
      </div>
    </Dialog>
  );
}
