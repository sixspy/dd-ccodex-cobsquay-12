/* global Vue */
(function () {
  const { defineComponent } = Vue;

  const LoginView = defineComponent({
    name: "LoginView",
    props: ["api"],
    emits: ["login", "toast"],
    data() {
      return {
        username: "quay01",
        password: "quay01",
        loading: false,
        health: null,
      };
    },
    mounted() {
      this.api.health().then((h) => (this.health = h)).catch(() => {});
    },
    methods: {
      async submit() {
        this.loading = true;
        try {
          const user = await this.api.login(this.username, this.password);
          this.$emit("login", user);
        } catch (e) {
          this.$emit("toast", e.message || "登录失败");
        } finally {
          this.loading = false;
        }
      },
    },
    template: `
    <section class="panel login-panel">
      <h1>码头值班登录</h1>
      <p class="muted">账号 quay01 / quay01 · COBS/SLIP 填充帧遥测</p>
      <form class="form-grid" @submit.prevent="submit">
        <label>值班账号<input v-model="username" autocomplete="username" /></label>
        <label>口令<input v-model="password" type="password" autocomplete="current-password" /></label>
        <button class="primary" :disabled="loading">{{ loading ? '校验中…' : '进入控制台' }}</button>
      </form>
      <p class="footnote" v-if="health">服务状态 {{ health.status }} · 库 {{ health.db }}</p>
    </section>`,
  });

  const FeedView = defineComponent({
    name: "FeedView",
    props: ["api"],
    emits: ["toast"],
    data() {
      return {
        berths: [],
        feeds: [],
        form: { berth_id: 1, hoist_label: "HOIST-01", payload: "QCARGO-吊具姿态|北岸|序列001" },
        lastResult: null,
        sampleHint: true,
      };
    },
    async mounted() {
      await this.refresh();
    },
    methods: {
      async refresh() {
        try {
          const b = await this.api.berths();
          this.berths = b.items || [];
          if (this.berths.length && !this.form.berth_id) {
            this.form.berth_id = this.berths[0].id;
          }
          const f = await this.api.feeds();
          this.feeds = f.items || [];
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
      async submitFeed() {
        try {
          const res = await this.api.feed({
            berth_id: Number(this.form.berth_id),
            hoist_label: this.form.hoist_label,
            payload: this.form.payload,
          });
          this.lastResult = res;
          this.$emit("toast", res.ok ? "投喂成功，已生成 SLIP 帧" : "投喂失败");
          await this.refresh();
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
    },
    computed: {
      helpHtml() {
        return window.CobsquayHelp ? window.CobsquayHelp.renderHelp("feed") : "";
      },
    },
    template: `
    <section class="split">
      <div class="panel">
        <h2>吊次遥测投喂</h2>
        <p class="muted">明文载荷经 COBS 再 SLIP 封帧，供沙箱试解与正式升册。</p>
        <form class="form-grid" @submit.prevent="submitFeed">
          <label>泊位
            <select v-model="form.berth_id">
              <option v-for="b in berths" :key="b.id" :value="b.id">{{ b.code }} · {{ b.name }}</option>
            </select>
          </label>
          <label>吊具标号<input v-model="form.hoist_label" /></label>
          <label>载荷文本<textarea v-model="form.payload" rows="4"></textarea></label>
          <button class="primary">生成填充帧并入库</button>
        </form>
        <div v-if="lastResult && lastResult.ok" class="result-card">
          <h3>最近帧摘要</h3>
          <p>feed #{{ lastResult.feed_id }} · 长 {{ lastResult.stuffed_len }} 字节</p>
          <pre class="hex">{{ lastResult.stuffed_hex }}</pre>
        </div>
        <div v-html="helpHtml"></div>
      </div>
      <div class="panel table-panel">
        <h3>近期投喂</h3>
        <table>
          <thead><tr><th>ID</th><th>泊位</th><th>吊具</th><th>争用样本</th><th>预览</th><th>时间</th></tr></thead>
          <tbody>
            <tr v-for="row in feeds" :key="row.id">
              <td>{{ row.id }}</td><td>{{ row.berth_code }}</td><td>{{ row.hoist_label }}</td>
              <td><span v-if="row.sample_code" class="badge-sample">{{ row.sample_code }}</span><span v-else class="muted">—</span></td>
              <td class="mono">{{ row.payload_preview }}</td><td>{{ row.created_at }}</td>
            </tr>
          </tbody>
        </table>
        <p class="footnote" v-if="sampleHint">样本 <b>QY-DUAL-BOX-12</b>（feed #112 · HOIST-BETA · 乙一泊位）是刀12 双沙箱争用的固定缓冲，可在「正式吊次册」页发起裁定演练。</p>
      </div>
    </section>`,
  });

  const SandboxView = defineComponent({
    name: "SandboxView",
    props: ["api"],
    emits: ["toast"],
    data() {
      return {
        feeds: [],
        frameHex: "",
        feedId: null,
        result: null,
        cuts: [],
        cut12: null,
        cut12Loading: false,
      };
    },
    async mounted() {
      try {
        const f = await this.api.feeds();
        this.feeds = f.items || [];
        if (this.feeds[0]) {
          this.feedId = this.feeds[0].id;
          this.frameHex = this.feeds[0].stuffed_hex;
        }
        const c = await this.api.cuts();
        this.cuts = c.items || [];
      } catch (e) {
        this.$emit("toast", e.message);
      }
    },
    methods: {
      pickFeed(id) {
        const row = this.feeds.find((x) => x.id === id);
        if (row) this.frameHex = row.stuffed_hex;
      },
      async runDecode() {
        try {
          this.result = await this.api.sandbox({ frame_hex: this.frameHex, feed_id: this.feedId });
          this.$emit("toast", this.result.decode_ok ? "沙箱试解通过" : "试解失败，见详情");
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
      async probeCut(id) {
        try {
          if (Number(id) === 12) {
            this.cut12Loading = true;
            try {
              // 携带当前帧；若当前帧正是 QY-DUAL-BOX-12 样本帧，后端会自动识别样本。
              const r = await this.api.cutProbe(12, { sample: "QY-DUAL-BOX-12", frame_hex: this.frameHex });
              this.cut12 = r;
              this.$emit(
                "toast",
                r.status === "adjudicated"
                  ? "刀12 裁定：" + (r.winner_side === "left" ? "左沙箱" : "右沙箱") + "先到成正式，另一路入拒帧廊"
                  : "刀12 → " + r.status
              );
            } finally {
              this.cut12Loading = false;
            }
            return;
          }
          const r = await this.api.cutProbe(id, { frame_hex: this.frameHex });
          this.$emit("toast", "刀" + id + " → " + r.status);
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
    },
    template: `
    <section class="panel">
      <h2>填充帧沙箱</h2>
      <p class="muted">在此试解 SLIP+COBS，不直接改动正式吊次册；刀12「双沙箱争用」已落地为 QY-DUAL-BOX-12 真实并发裁定，其余十四刀探测仍返回 pending 预埋。</p>
      <div class="sandbox-grid">
        <label>关联投喂
          <select v-model="feedId" @change="pickFeed(Number(feedId))">
            <option v-for="f in feeds" :key="f.id" :value="f.id">#{{ f.id }} {{ f.hoist_label }}</option>
          </select>
        </label>
        <label>帧十六进制<textarea v-model="frameHex" rows="6" class="mono"></textarea></label>
        <button class="primary" @click="runDecode">试解帧</button>
      </div>
      <div v-if="result" class="result-card" :class="{ ok: result.decode_ok, bad: !result.decode_ok }">
        <h3>试解结果</h3>
        <p>通过：{{ result.decode_ok ? '是' : '否' }}</p>
        <p v-if="result.slip_error">SLIP：{{ result.slip_error }}</p>
        <p v-if="result.cobs_error">COBS：{{ result.cobs_error }}</p>
        <p v-if="result.roundtrip">往返载荷 {{ result.roundtrip.payload_hex }}</p>
      </div>
      <div class="cuts-grid">
        <button v-for="c in cuts" :key="c.cut_id" class="ghost" :disabled="cut12Loading && c.cut_id === 12" @click="probeCut(c.cut_id)">
          刀{{ c.cut_id }} {{ c.title }}{{ c.cut_id === 12 && cut12Loading ? '…' : '' }}
        </button>
      </div>
      <div v-if="cut12 && cut12.status === 'adjudicated'" class="cq-panel result-card ok">
        <h3>刀12 双沙箱争用裁定 · {{ cut12.sample_code }}</h3>
        <p class="muted">缓冲 {{ cut12.buffer_key }} · 规则 {{ cut12.rule }} · 场次 {{ cut12.race_id }}</p>
        <div class="lamp-row">
          <div v-for="(lamp, side) in cut12.lamps" :key="side" class="lamp-card" :class="lamp.lamp">
            <span class="lamp-dot" :class="lamp.lamp"></span>
            <div>
              <div class="lamp-title">{{ lamp.label }}</div>
              <div class="lamp-state">{{ lamp.state === 'legal_success' ? '先到 · 承认正式吊次' : '晚到 · 拒帧留痕' }}</div>
            </div>
          </div>
        </div>
        <table class="cq-mini">
          <thead><tr><th>册面行数</th><th>裁定前</th><th>裁定后</th><th>净增</th><th>落册延迟</th><th>预算</th></tr></thead>
          <tbody><tr>
            <td>正式吊次册（泊位）</td>
            <td>{{ cut12.rows_before }}</td><td>{{ cut12.rows_after }}</td>
            <td><span class="pill ok">+{{ cut12.net_increase }}</span></td>
            <td>{{ Number(cut12.latency_ms).toFixed(1) }} ms</td>
            <td>{{ cut12.latency_budget_ms }} ms <span :class="['pill', cut12.within_budget ? 'ok' : 'bad']">{{ cut12.within_budget ? '预算内' : '出线' }}</span></td>
          </tr></tbody>
        </table>
        <p class="footnote">
          胜出：<b>{{ cut12.winner && cut12.winner.label }}</b> → 正式册序 {{ cut12.winner && cut12.winner.formal && cut12.winner.formal.sequence_no }}；
          落败：<b>{{ cut12.loser && cut12.loser.label }}</b> → 拒帧廊 #{{ cut12.loser && cut12.loser.refuse_id }}（{{ cut12.refuse && cut12.refuse.status_label || cut12.refuse && cut12.refuse.status }}）。
          三面对同一裁定同源一致：{{ cut12.surfaces_consistent ? '是 ✓' : '否 ✗' }}
        </p>
      </div>
    </section>`,
  });

  const FormalView = defineComponent({
    name: "FormalView",
    props: ["api"],
    emits: ["toast"],
    data() {
      return {
        items: [],
        feedId: "",
        versionId: 1,
        cq: null,
        cqLoading: false,
        cqState: null,
      };
    },
    async mounted() {
      await this.load();
      await this.loadCqState();
    },
    methods: {
      async load() {
        try {
          const res = await this.api.formalList();
          this.items = res.items || [];
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
      async loadCqState() {
        try {
          const res = await this.api.contentionState({ sample_code: "QY-DUAL-BOX-12" });
          this.cqState = res.race || null;
          if (this.cqState && this.cqState.status === "adjudicated" && !this.cq) {
            this.cq = this.cqState;
          }
        } catch (e) {
          /* 争用面不可用时不阻塞册面 */
        }
      },
      async runCqDrill() {
        this.cqLoading = true;
        try {
          const r = await this.api.cutProbe(12, { sample: "QY-DUAL-BOX-12" });
          this.cq = r;
          this.$emit(
            "toast",
            r.status === "adjudicated"
              ? "刀12 完成：册面净增 1 笔，" + (r.winner_side === "left" ? "左" : "右") + "沙箱成正式，落败方已入拒帧廊"
              : "刀12 状态：" + r.status
          );
          await this.load();
          await this.loadCqState();
        } catch (e) {
          this.$emit("toast", e.message);
        } finally {
          this.cqLoading = false;
        }
      },
      async commit() {
        try {
          const res = await this.api.formalCommit({
            feed_id: Number(this.feedId),
            frame_version_id: Number(this.versionId),
          });
          if (res.ok) {
            this.$emit("toast", "已写入正式册 序" + res.sequence_no);
          } else if (res.error === "contention_lost") {
            this.$emit("toast", "并发争用落败：本路已登记拒帧廊，未写正式册");
          } else {
            this.$emit("toast", res.error || "失败");
          }
          await this.load();
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
    },
    template: `
    <section class="panel">
      <h2>正式吊次册</h2>
      <p class="muted">仅 decode 通过且版本已登记之投喂可升册；同一缓冲被双沙箱争抢时，裁定只承认先到一路。</p>

      <div class="cq-panel">
        <div class="cq-head">
          <div>
            <h3>刀12 · 双沙箱争用复现 <span class="badge-sample">QY-DUAL-BOX-12</span></h3>
            <p class="muted">样本缓冲 HOIST-BETA（B-B1 乙一泊位 / feed #112）。开抢前册面行数已知；左右两沙箱以真实并发同抢，结局只留一种。</p>
          </div>
          <button class="primary" :disabled="cqLoading" @click="runCqDrill">{{ cqLoading ? '双沙箱对打中…' : '发起双沙箱争用裁定' }}</button>
        </div>
        <div v-if="cq" class="cq-verdict">
          <div class="lamp-row">
            <div v-for="(lamp, side) in cq.lamps" :key="side" class="lamp-card" :class="lamp.lamp">
              <span class="lamp-dot" :class="lamp.lamp"></span>
              <div>
                <div class="lamp-title">{{ lamp.label }}</div>
                <div class="lamp-state">{{ lamp.state === 'legal_success' ? '先到 · 正式吊次 +1' : '晚到 · 拒帧廊留痕' }}</div>
              </div>
            </div>
          </div>
          <div class="cq-metrics">
            <div class="cq-metric"><span class="cq-num">{{ cq.rows_before ?? cq.baseline_count }}</span><label>开抢前册行数</label></div>
            <div class="cq-arrow">→</div>
            <div class="cq-metric"><span class="cq-num">{{ cq.rows_after ?? '—' }}</span><label>裁定后册行数</label></div>
            <div class="cq-metric"><span class="cq-num ok">+{{ cq.net_increase ?? '—' }}</span><label>净增（到顶一笔）</label></div>
            <div class="cq-metric"><span class="cq-num">{{ cq.latency_ms != null ? Number(cq.latency_ms).toFixed(1) : '—' }}ms</span><label>落册延迟 / 预算 {{ cq.latency_budget_ms }}ms</label></div>
            <div class="cq-metric"><span :class="['cq-num', cq.within_budget ? 'ok' : 'bad']">{{ cq.within_budget ? '预算内' : '出线' }}</span><label>第二轴</label></div>
            <div class="cq-metric"><span :class="['cq-num', cq.surfaces_consistent ? 'ok' : 'bad']">{{ cq.surfaces_consistent ? '同源一致' : '不一致' }}</span><label>三面核对</label></div>
          </div>
          <p class="footnote">
            当班选定（不许改口）：<b>{{ cq.winner_side === 'left' ? '左填充帧沙箱' : '右填充帧沙箱' }}</b> 先到胜出，
            正式行 #{{ cq.winner && cq.winner.formal_entry_id }}（序 {{ cq.winner && cq.winner.formal && cq.winner.formal.sequence_no }}）；
            落败方 <b>{{ cq.loser_side === 'left' ? '左填充帧沙箱' : '右填充帧沙箱' }}</b> 留下拒帧痕 #{{ cq.loser && cq.loser.refuse_id }}。
            场次 {{ cq.race_id }}
          </p>
        </div>
        <p v-else class="muted cq-empty">尚未运行裁定。点击按钮后，此处与拒帧廊、线速稳定板将显示同一裁定结果。</p>
      </div>

      <div class="inline-form">
        <label>投喂 ID<input v-model="feedId" /></label>
        <label>帧版本<input v-model="versionId" type="number" min="1" /></label>
        <button class="primary" @click="commit">确认升册</button>
        <button class="ghost" @click="load">刷新</button>
      </div>
      <table>
        <thead><tr><th>序</th><th>泊位</th><th>吊具</th><th>版本</th><th>载荷</th><th>时间</th></tr></thead>
        <tbody>
          <tr v-for="row in items" :key="row.id" :class="{ 'row-contention': cq && cq.winner && cq.winner.formal_entry_id && row.id === cq.winner.formal_entry_id }">
            <td>{{ row.sequence_no }}</td>
            <td>{{ row.berth_code }}</td>
            <td>{{ row.hoist_label }}<span v-if="cq && cq.winner && cq.winner.formal_entry_id && row.id === cq.winner.formal_entry_id" class="badge-sample">刀12胜出</span></td>
            <td>{{ row.version_label }}</td>
            <td class="mono">{{ row.payload_hex }}</td>
            <td>{{ row.committed_at }}</td>
          </tr>
        </tbody>
      </table>
    </section>`,
  });

  const RefuseView = defineComponent({
    name: "RefuseView",
    props: ["api"],
    emits: ["toast"],
    data() {
      return { items: [], summary: {}, probeHex: "c0c0" };
    },
    async mounted() {
      await this.reload();
    },
    methods: {
      async reload() {
        try {
          const res = await this.api.refuseList();
          this.items = res.items || [];
          this.summary = res.summary || {};
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
      async probe() {
        try {
          await this.api.refuseProbe({ frame_hex: this.probeHex, source: "ui" });
          this.$emit("toast", "已探测帧");
          await this.reload();
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
    },
    template: `
    <section class="panel">
      <h2>拒帧廊</h2>
      <p class="muted">展示被拒帧与原因，禁止与正式册混读假绿。</p>
      <p>累计 {{ summary.total || 0 }} 条</p>
      <div class="inline-form">
        <input v-model="probeHex" class="mono wide" />
        <button @click="probe">探测并登记</button>
      </div>
      <table>
        <thead><tr><th>来源</th><th>原因</th><th>状态</th><th>说明</th><th>帧</th></tr></thead>
        <tbody>
          <tr v-for="row in items" :key="row.id" :class="{ 'row-contention': row.reason_code === 'sandbox_contention_lost' }">
            <td>{{ row.source }}<span v-if="row.race_id" class="badge-sample">{{ row.race_id }}</span></td>
            <td><span class="pill bad">{{ row.display_status }}</span></td>
            <td><span :class="['pill', row.status === 'draft' ? 'warn' : (row.reason_code === 'sandbox_contention_lost' ? 'bad' : 'ok')]">{{ row.status_label || (row.status === 'draft' ? '拒帧草稿' : '已登记') }}</span></td>
            <td>{{ row.reason_text }}</td>
            <td class="mono small">{{ row.frame_hex }}</td>
          </tr>
        </tbody>
      </table>
    </section>`,
  });

  const LinePerfView = defineComponent({
    name: "LinePerfView",
    props: ["api"],
    emits: ["toast"],
    data() {
      return {
        board: { samples: [], aggregate: {} },
        form: { berth_id: 1, bps: 110000, budget_bps: 128000 },
        berths: [],
      };
    },
    async mounted() {
      try {
        const b = await this.api.berths();
        this.berths = b.items || [];
      } catch (e) {
        /* ignore */
      }
      await this.refresh();
    },
    methods: {
      async refresh() {
        try {
          this.board = await this.api.lineBoard();
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
      async sample() {
        try {
          await this.api.lineSample({
            berth_id: Number(this.form.berth_id),
            bps: Number(this.form.bps),
            budget_bps: Number(this.form.budget_bps),
          });
          this.$emit("toast", "已记录线速采样");
          await this.refresh();
        } catch (e) {
          this.$emit("toast", e.message);
        }
      },
    },
    template: `
    <section class="panel">
      <h2>线速稳定板</h2>
      <p class="muted">对比预算线速与实测，越阈不得标齐套绿；刀12 双沙箱争用灯与正式册、拒帧廊同源裁定，不得把两路都画成合法成功。</p>
      <div v-if="board.contention_lamps && board.contention_lamps.latest" class="cq-panel lamp-board">
        <div class="cq-head">
          <div>
            <h3>双沙箱争用灯 · <span class="badge-sample">{{ board.contention_lamps.latest.sample_code }}</span></h3>
            <p class="muted">场次 {{ board.contention_lamps.latest.race_id }} · 裁定胜方 {{ board.contention_lamps.latest.winner_side === 'left' ? '左沙箱' : '右沙箱' }} · 三面同源一致：{{ board.contention_lamps.latest.surfaces_consistent ? '是' : '否' }}</p>
          </div>
          <button class="ghost" @click="refresh">刷新灯态</button>
        </div>
        <div class="lamp-row">
          <div v-for="(lamp, side) in board.contention_lamps.latest.lamps" :key="side" class="lamp-card" :class="lamp.lamp">
            <span class="lamp-dot" :class="lamp.lamp"></span>
            <div>
              <div class="lamp-title">{{ lamp.label }}</div>
              <div class="lamp-state">{{ lamp.state === 'legal_success' ? '合法成功灯（承认正式吊次）' : '争用落败灯（拒帧廊留痕，不亮成功）' }}</div>
              <div class="muted small">实测 {{ lamp.bps }} bps / 预算 {{ lamp.budget_bps }} · 齐套标记 {{ lamp.kit_green ? '绿' : '灭' }}</div>
            </div>
          </div>
        </div>
      </div>
      <div class="stats">
        <div class="stat">均值 {{ Number(board.aggregate.avg_bps || 0).toFixed(0) }} bps</div>
        <div class="stat">峰值 {{ Number(board.aggregate.peak_bps || 0).toFixed(0) }} bps</div>
        <div class="stat">越阈次数 {{ board.aggregate.over_count || 0 }}</div>
      </div>
      <div class="inline-form">
        <select v-model="form.berth_id">
          <option v-for="b in berths" :key="b.id" :value="b.id">{{ b.code }}</option>
        </select>
        <input v-model="form.bps" type="number" placeholder="实测 bps" />
        <input v-model="form.budget_bps" type="number" placeholder="预算 bps" />
        <button class="primary" @click="sample">录入采样</button>
      </div>
      <table>
        <thead><tr><th>泊位</th><th>实测</th><th>预算</th><th>稳定</th><th>齐套</th><th>时间</th></tr></thead>
        <tbody>
          <tr v-for="s in board.samples" :key="s.id">
            <td>{{ s.berth_code }}</td>
            <td>{{ s.bps }}</td>
            <td>{{ s.budget_bps }}</td>
            <td>{{ s.stable_label }}</td>
            <td><span :class="['pill', s.source === 'contention_cut12' ? (s.kit_green ? 'ok' : 'bad') : (s.kit_green && s.stable ? 'ok' : 'warn')]">{{ s.kit_label }}</span><span v-if="s.source === 'contention_cut12'" class="badge-sample">{{ s.side === 'left' ? '左沙箱' : '右沙箱' }}</span></td>
            <td>{{ s.sampled_at }}</td>
          </tr>
        </tbody>
      </table>
    </section>`,
  });

  window.CobsquayViews = {
    LoginView,
    FeedView,
    SandboxView,
    FormalView,
    RefuseView,
    LinePerfView,
  };
})();