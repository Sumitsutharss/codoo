console.log("🚀 CODOO v3.0 loaded - Ultimate Edition");

const AI_ENDPOINT = "https://codoo-ai-proxy.sumitsutharmain.workers.dev";

/* ======================
   STATE MANAGEMENT
====================== */
class CodooState {
  constructor() {
    this.currentProblem = null;
    this.hintLevel = 0; // 0, 1, 2, 3
    this.timerStarted = false;
    this.timerSeconds = 0;
    this.timerInterval = null;
    this.focusMode = false;
    this.solutionUnlocked = false;
    this.settings = this.loadSettings();
    this.mood = 'ready'; // ready, thinking, happy, celebrating, warning
  }

  loadSettings() {
    const defaults = {
      timerDuration: 900, // 15 minutes default
      autoStartTimer: false,
      showTimer: true,
      buttonPosition: { x: 20, y: 20 },
      personality: 'friendly', // friendly, professional, casual
      theme: 'gradient' // gradient, dark, light
    };
    
    const saved = localStorage.getItem('codoo-settings');
    return saved ? { ...defaults, ...JSON.parse(saved) } : defaults;
  }

  saveSettings() {
    localStorage.setItem('codoo-settings', JSON.stringify(this.settings));
  }

  startTimer() {
    if (this.timerStarted) return;
    
    this.timerStarted = true;
    this.timerSeconds = 0;
    
    this.timerInterval = setInterval(() => {
      this.timerSeconds++;
      this.updateTimerDisplay();
      
      // Unlock solution after configured time
      if (this.timerSeconds >= this.settings.timerDuration) {
        this.unlockSolution();
      }
    }, 1000);
  }

  stopTimer() {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  }

  resetTimer() {
    this.stopTimer();
    this.timerStarted = false;
    this.timerSeconds = 0;
    this.solutionUnlocked = false;
    this.updateTimerDisplay();
  }

  unlockSolution() {
    this.solutionUnlocked = true;
    this.updateUI();
    this.showNotification("⏰ Time's up! Solution unlocked!");
  }

  updateTimerDisplay() {
    const button = document.getElementById('codoo-button');
    if (button && this.settings.showTimer) {
      const minutes = Math.floor(this.timerSeconds / 60);
      const seconds = this.timerSeconds % 60;
      button.setAttribute('data-timer', `${minutes}:${seconds.toString().padStart(2, '0')}`);
    }
  }

  updateUI() {
    // Will be called to refresh UI based on state
    const panel = document.getElementById('codoo-panel');
    if (panel) {
      updatePanelContent();
    }
  }

  showNotification(message) {
    const notif = document.createElement('div');
    notif.className = 'codoo-notification';
    notif.textContent = message;
    notif.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      color: white;
      padding: 15px 25px;
      border-radius: 12px;
      box-shadow: 0 10px 30px rgba(0,0,0,0.3);
      z-index: 10000000;
      animation: slideInRight 0.3s ease-out;
      font-family: 'Segoe UI', Arial, sans-serif;
      font-weight: 600;
    `;
    
    document.body.appendChild(notif);
    
    setTimeout(() => {
      notif.style.animation = 'slideOutRight 0.3s ease-out';
      setTimeout(() => notif.remove(), 300);
    }, 3000);
  }
}

const state = new CodooState();

/* ======================
   PROBLEM EXTRACTOR
====================== */
class ProblemExtractor {
  constructor() {
    this.cache = null;
    this.cacheTimestamp = 0;
    this.CACHE_DURATION = 30000;
  }

  async extract() {
    if (this.cache && Date.now() - this.cacheTimestamp < this.CACHE_DURATION) {
      return this.cache;
    }

    const strategies = [
      this.strategyGraphQL.bind(this),
      this.strategyMetaTags.bind(this),
      this.strategyDOM.bind(this),
      this.strategyURLAPI.bind(this),
    ];

    for (let i = 0; i < strategies.length; i++) {
      try {
        const result = await strategies[i]();
        if (this.validate(result)) {
          this.cache = result;
          this.cacheTimestamp = Date.now();
          state.currentProblem = result;
          return result;
        }
      } catch (e) {
        console.warn(`Strategy ${i + 1} failed:`, e.message);
      }
    }

    throw new Error("All extraction strategies failed");
  }

  validate(problem) {
    return problem && problem.title && problem.title.length > 3 && 
           problem.description && problem.description.length > 100;
  }

  async strategyGraphQL() {
    if (window.__PRELOADED_STATE__?.question?.question) {
      const q = window.__PRELOADED_STATE__.question.question;
      return {
        title: q.title,
        description: this.cleanHTML(q.content),
        difficulty: q.difficulty,
        examples: this.extractExamples(q.content),
        constraints: this.extractConstraints(q.content),
        source: "graphql-state",
      };
    }
    throw new Error("No GraphQL data");
  }

  strategyMetaTags() {
    const ldJson = document.querySelector('script[type="application/ld+json"]');
    if (ldJson) {
      const data = JSON.parse(ldJson.textContent);
      if (data.name && data.description) {
        return {
          title: data.name,
          description: data.description,
          difficulty: data.difficulty,
          source: "meta-tags",
        };
      }
    }
    throw new Error("No meta tags");
  }

  strategyDOM() {
    const title = this.findTitle();
    const description = this.findDescription();
    const examples = this.findExamples();
    const constraints = this.findConstraints();

    return { title, description, examples, constraints, source: "dom" };
  }

  findTitle() {
    const selectors = [
      '[data-cy="question-title"]',
      'a[href*="/problems/"]',
      '.text-title-large',
      'div[data-track-label="question-title"]',
      'h1', 'h2', 'h4'
    ];

    for (const sel of selectors) {
      const el = document.querySelector(sel);
      const text = el?.innerText?.trim();
      if (text && text.length > 3 && text.length < 200) {
        return text.replace(/^\d+\.\s*/, '').replace(/\s*-\s*LeetCode.*$/i, '').trim();
      }
    }
    throw new Error("Title not found");
  }

  findDescription() {
    const selectors = [
      '[data-track-load="description_content"]',
      '[class*="elfjS"]',
      '[class*="content__"]',
      '.question-content',
      'div[data-key="description"]',
    ];

    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) {
        const text = el.innerText.trim();
        if (text.length > 150) return this.cleanDescription(text);
      }
    }
    throw new Error("Description not found");
  }

  findExamples() {
    const examples = [];
    const preBlocks = document.querySelectorAll('pre');
    
    preBlocks.forEach(block => {
      const text = block.innerText.trim();
      if (text.includes('Input:') || text.includes('Output:')) {
        examples.push(text);
      }
    });

    return examples.slice(0, 3).join('\n\n');
  }

  findConstraints() {
    const allText = document.body.innerText;
    const match = allText.match(/Constraints?:?\s*([\s\S]*?)(?=Example|Follow[- ]up|$)/i);
    
    if (match) {
      return match[1].split('\n').filter(l => l.trim()).slice(0, 10).join('\n').trim();
    }
    return '';
  }

  async strategyURLAPI() {
    const slug = this.getSlugFromURL();
    if (!slug) throw new Error("No slug");

    const response = await fetch('https://leetcode.com/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: `query getQuestionDetail($titleSlug: String!) {
          question(titleSlug: $titleSlug) { title content difficulty }
        }`,
        variables: { titleSlug: slug },
      }),
    });

    const data = await response.json();
    const q = data.data?.question;
    if (!q) throw new Error("API returned no question");

    return {
      title: q.title,
      description: this.cleanHTML(q.content),
      difficulty: q.difficulty,
      source: "api",
    };
  }

  getSlugFromURL() {
    const match = window.location.pathname.match(/\/problems\/([^\/]+)/);
    return match ? match[1] : null;
  }

  cleanHTML(html) {
    if (!html) return '';
    const temp = document.createElement('div');
    temp.innerHTML = html;
    temp.querySelectorAll('script, style').forEach(el => el.remove());
    return temp.innerText.replace(/\s+/g, ' ').trim();
  }

  cleanDescription(text) {
    return text.replace(/\s+/g, ' ').slice(0, 4000).trim();
  }

  extractExamples(html) {
    const temp = document.createElement('div');
    temp.innerHTML = html;
    const examples = [];
    temp.querySelectorAll('pre, code').forEach(el => {
      const text = el.innerText.trim();
      if (text.includes('Input:') || text.includes('Output:')) examples.push(text);
    });
    return examples.join('\n\n');
  }

  extractConstraints(html) {
    const temp = document.createElement('div');
    temp.innerHTML = html;
    const text = temp.innerText;
    const match = text.match(/Constraints?:?\s*([\s\S]*?)(?=Example|$)/i);
    return match ? match[1].trim() : '';
  }
}

/* ======================
   PROMPT ENGINE
====================== */
class PromptEngine {
  buildSystemPrompt() {
    return `You are CODOO, an expert coding mentor for competitive programming.

CRITICAL RULES:
1. ONLY solve the problem explicitly provided
2. NEVER reference other problems
3. Match the programming language in user's code
4. Be ${state.settings.personality === 'professional' ? 'professional and concise' : 
       state.settings.personality === 'casual' ? 'friendly and casual' : 
       'encouraging and supportive'}

Your modes:
- HINT_1: Gentle nudge, ask thought-provoking question
- HINT_2: Suggest algorithmic approach without details
- HINT_3: Detailed approach with pseudocode
- EXPLAIN: Break down problem in 3-4 clear steps
- SOLUTION: Complete working code with explanation`;
  }

  createPrompt(mode, problem, userCode, language) {
    const systemPrompt = this.buildSystemPrompt();
    let userPrompt = '';

    const problemContext = `
# PROBLEM TO SOLVE:
Title: ${problem.title}
Description: ${problem.description}
${problem.examples ? `\nExamples:\n${problem.examples}` : ''}
${problem.constraints ? `\nConstraints:\n${problem.constraints}` : ''}

User's Code (${language}):
\`\`\`${language}
${userCode || '// No code written yet'}
\`\`\`
`;

    if (mode === 'HINT_1') {
      userPrompt = `${problemContext}

TASK: GENTLE HINT (Level 1)
Ask ONE thought-provoking question that guides them toward the solution without revealing it.
Keep it to 1-2 sentences. Make them think!`;
    } 
    else if (mode === 'HINT_2') {
      userPrompt = `${problemContext}

TASK: MEDIUM HINT (Level 2)
Suggest the general algorithmic approach (e.g., "two pointers", "hash map", "DP").
Give a brief explanation of WHY this approach works.
2-3 sentences. NO code yet.`;
    }
    else if (mode === 'HINT_3') {
      userPrompt = `${problemContext}

TASK: STRONG HINT (Level 3)
Provide detailed approach with pseudocode.
Include:
1. Algorithm overview
2. Step-by-step logic
3. Pseudocode (NOT actual code)
Keep it clear and structured.`;
    }
    else if (mode === 'EXPLAIN') {
      userPrompt = `${problemContext}

TASK: EXPLAIN PROBLEM
Break down this problem into 3-4 clear steps:
1. What are we asked to do?
2. What's the key insight?
3. What approach should we use?
4. What edge cases should we consider?

Be concise and clear. Each point should be 1-2 sentences.`;
    }
    else {
      userPrompt = `${problemContext}

TASK: SOLUTION MODE
Provide a complete, correct solution that:
1. Solves THIS EXACT PROBLEM
2. Uses ${language}
3. Follows LeetCode style and conventions
4. Includes clear comments

Format EXACTLY like this:
\`\`\`${language}
[complete solution code with comments]
\`\`\`

Then provide separately:

**TIME COMPLEXITY**
O(?) - [brief explanation]

**SPACE COMPLEXITY**
O(?) - [brief explanation]

**APPROACH**
[2-3 sentence explanation of the solution strategy]`;
    }

    return { systemPrompt, userPrompt };
  }
}

/* ======================
   CODE READER
====================== */
function getUserCode() {
  const monaco = document.querySelector('.monaco-editor');
  if (monaco) {
    const model = monaco.innerText || '';
    if (model.trim().length > 10) return model.trim();
  }

  const viewLines = document.querySelector('.view-lines');
  if (viewLines) {
    const code = viewLines.innerText.trim();
    if (code.length > 10) return code;
  }

  const ace = document.querySelector('.ace_text-layer');
  if (ace) return ace.innerText.trim();

  return '';
}

function detectLanguage() {
  const langButton = document.querySelector('[id*="lang"]');
  if (langButton) {
    const text = langButton.innerText.toLowerCase();
    if (text.includes('c++')) return 'cpp';
    if (text.includes('python')) return 'python';
    if (text.includes('java')) return 'java';
    if (text.includes('javascript')) return 'javascript';
  }

  const code = getUserCode();
  if (code.includes('def ') || code.includes('self.')) return 'python';
  if (code.includes('function') || code.includes('const ')) return 'javascript';
  if (code.includes('public class')) return 'java';
  if (code.includes('#include')) return 'cpp';

  return 'cpp';
}

/* ======================
   UI - FLOATING BUTTON
====================== */
function createFloatingButton() {
  if (document.getElementById("codoo-button")) return;

  const btn = document.createElement("div");
  btn.id = "codoo-button";
  btn.className = "codoo-animated";
  btn.innerHTML = getMoodEmoji(state.mood);

  const pos = state.settings.buttonPosition;
  Object.assign(btn.style, {
    position: "fixed",
    bottom: `${pos.y}px`,
    right: `${pos.x}px`,
    width: "64px",
    height: "64px",
    background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
    color: "#fff",
    borderRadius: "50%",
    fontSize: "32px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "move",
    zIndex: "9999999",
    boxShadow: "0 8px 25px rgba(102, 126, 234, 0.5)",
    transition: "all 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
    userSelect: "none",
  });

  btn.onclick = togglePanel;
  makeDraggable(btn);
  addHoverTimer(btn);
  
  document.body.appendChild(btn);
}

function getMoodEmoji(mood) {
  const emojis = {
    ready: '🤖',
    thinking: '🧠',
    happy: '😊',
    celebrating: '🎉',
    warning: '⚠️',
    sleeping: '😴',
    excited: '🚀'
  };
  return emojis[mood] || '🤖';
}

function updateButtonMood(mood) {
  state.mood = mood;
  const btn = document.getElementById('codoo-button');
  if (btn) {
    btn.innerHTML = getMoodEmoji(mood);
    btn.style.animation = 'bounce 0.6s ease';
    setTimeout(() => btn.style.animation = '', 600);
  }
}

function makeDraggable(element) {
  let pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;
  let isDragging = false;

  element.onmousedown = dragMouseDown;

  function dragMouseDown(e) {
    if (e.target !== element) return;
    e.preventDefault();
    isDragging = false;
    pos3 = e.clientX;
    pos4 = e.clientY;
    document.onmouseup = closeDragElement;
    document.onmousemove = elementDrag;
  }

  function elementDrag(e) {
    e.preventDefault();
    isDragging = true;
    pos1 = pos3 - e.clientX;
    pos2 = pos4 - e.clientY;
    pos3 = e.clientX;
    pos4 = e.clientY;

    const newBottom = window.innerHeight - e.clientY;
    const newRight = window.innerWidth - e.clientX;

    element.style.bottom = newBottom + "px";
    element.style.right = newRight + "px";
  }

  function closeDragElement() {
    document.onmouseup = null;
    document.onmousemove = null;
    
    if (!isDragging) {
      togglePanel();
    } else {
      const rect = element.getBoundingClientRect();
      state.settings.buttonPosition = {
        x: window.innerWidth - rect.right,
        y: window.innerHeight - rect.bottom
      };
      state.saveSettings();
    }
  }
}

function addHoverTimer(button) {
  const tooltip = document.createElement('div');
  tooltip.className = 'codoo-timer-tooltip';
  tooltip.style.cssText = `
    position: fixed;
    background: rgba(0, 0, 0, 0.9);
    color: #4FC3F7;
    padding: 8px 12px;
    border-radius: 8px;
    font-size: 14px;
    font-weight: 600;
    font-family: 'Consolas', monospace;
    pointer-events: none;
    opacity: 0;
    transition: opacity 0.2s;
    z-index: 10000000;
    white-space: nowrap;
  `;
  document.body.appendChild(tooltip);

  button.addEventListener('mouseenter', (e) => {
    if (!state.settings.showTimer || !state.timerStarted) return;
    
    const minutes = Math.floor(state.timerSeconds / 60);
    const seconds = state.timerSeconds % 60;
    const timeLimit = Math.floor(state.settings.timerDuration / 60);
    
    tooltip.innerHTML = `⏱️ ${minutes}:${seconds.toString().padStart(2, '0')} / ${timeLimit}:00`;
    
    const rect = button.getBoundingClientRect();
    tooltip.style.bottom = (window.innerHeight - rect.top + 10) + 'px';
    tooltip.style.right = (window.innerWidth - rect.right) + 'px';
    tooltip.style.opacity = '1';
  });

  button.addEventListener('mouseleave', () => {
    tooltip.style.opacity = '0';
  });
}

/* ======================
   CONTINUE IN NEXT PART...
====================== */
/* ======================
   UI - MAIN PANEL
====================== */
function togglePanel() {
  let panel = document.getElementById("codoo-panel");
  if (panel) {
    panel.remove();
    return;
  }

  createPanel();
}

function createPanel() {
  const panel = document.createElement("div");
  panel.id = "codoo-panel";
  panel.className = "codoo-panel-draggable";

  Object.assign(panel.style, {
    position: "fixed",
    top: "50%",
    left: "50%",
    transform: "translate(-50%, -50%)",
    width: "520px",
    maxWidth: "90vw",
    maxHeight: "80vh",
    background: "#0f1419",
    color: "#e6edf3",
    borderRadius: "16px",
    boxShadow: "0 25px 80px rgba(0,0,0,0.7)",
    fontFamily: "'Segoe UI', Arial, sans-serif",
    zIndex: "9999998",
    overflow: "hidden",
    display: "flex",
    flexDirection: "column",
  });

  panel.innerHTML = getPanelHTML();
  document.body.appendChild(panel);

  makePanelDraggable(panel);
  attachEventListeners();
  updatePanelContent();
}

function getPanelHTML() {
  return `
    <!-- Header -->
    <div class="codoo-header" style="
      padding: 16px 20px;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      display: flex;
      justify-content: space-between;
      align-items: center;
      cursor: move;
      user-select: none;">
      <div style="display: flex; align-items: center; gap: 10px;">
        <span style="font-size: 24px;">${getMoodEmoji(state.mood)}</span>
        <strong style="font-size: 18px;">CODOO v3.0</strong>
      </div>
      <div style="display: flex; gap: 12px; align-items: center;">
        <span id="codoo-timer-display" style="
          font-family: 'Consolas', monospace;
          font-size: 14px;
          background: rgba(255,255,255,0.2);
          padding: 4px 12px;
          border-radius: 8px;
          display: none;">
          00:00
        </span>
        <span id="codoo-settings-btn" style="cursor:pointer; font-size:20px;" title="Settings">⚙️</span>
        <span id="codoo-close" style="cursor:pointer; font-size:22px; padding: 4px 8px;">✖</span>
      </div>
    </div>

    <!-- Timer Controls -->
    <div id="timer-controls" style="
      padding: 12px 20px;
      background: #161b22;
      border-bottom: 1px solid #30363d;
      display: flex;
      gap: 10px;
      align-items: center;">
      <button id="btn-start-timer" class="codoo-btn-secondary">⏱️ Start Timer</button>
      <button id="btn-stop-timer" class="codoo-btn-secondary" style="display:none;">⏸️ Pause</button>
      <button id="btn-reset-timer" class="codoo-btn-secondary">🔄 Reset</button>
      <span style="flex: 1; text-align: right; font-size: 12px; color: #8b949e;">
        Solution unlocks in <span id="time-remaining">15:00</span>
      </span>
    </div>

    <!-- Main Content Area -->
    <div id="codoo-content" style="
      padding: 20px;
      overflow-y: auto;
      flex: 1;
      background: #0d1117;">
      
      <!-- Action Buttons -->
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 16px;">
        <button id="btn-explain" class="codoo-btn-primary">📖 Explain Question</button>
        <button id="btn-focus-mode" class="codoo-btn-primary">🎯 Focus Mode</button>
      </div>

      <!-- Progressive Hints -->
      <div style="margin-bottom: 16px;">
        <div style="color: #8b949e; font-size: 13px; margin-bottom: 8px; font-weight: 600;">
          💡 Progressive Hints
        </div>
        <div style="display: flex; gap: 8px;">
          <button id="btn-hint-1" class="codoo-btn-hint" data-level="1">
            Hint 1 ${state.hintLevel >= 1 ? '✓' : '🔒'}
          </button>
          <button id="btn-hint-2" class="codoo-btn-hint" data-level="2" ${state.hintLevel < 1 ? 'disabled' : ''}>
            Hint 2 ${state.hintLevel >= 2 ? '✓' : '🔒'}
          </button>
          <button id="btn-hint-3" class="codoo-btn-hint" data-level="3" ${state.hintLevel < 2 ? 'disabled' : ''}>
            Hint 3 ${state.hintLevel >= 3 ? '✓' : '🔒'}
          </button>
        </div>
      </div>

      <!-- Solution Button -->
      <div style="margin-bottom: 16px;">
        <button id="btn-solution" class="codoo-btn-solution" 
          ${!state.solutionUnlocked ? 'disabled' : ''}
          style="width: 100%; padding: 12px;">
          ${state.solutionUnlocked ? '✅ View Solution' : '🔒 Solution Locked (Complete timer or all hints)'}
        </button>
      </div>

      <!-- Output Area -->
      <div id="codoo-output" style="
        background: #161b22;
        border: 1px solid #30363d;
        border-radius: 8px;
        padding: 16px;
        font-size: 14px;
        line-height: 1.7;
        max-height: 400px;
        overflow-y: auto;
        font-family: 'Consolas', 'Monaco', monospace;
        color: #e6edf3;">
        <div style="text-align: center; color: #8b949e; padding: 20px;">
          <div style="font-size: 48px; margin-bottom: 12px;">🤖</div>
          <div style="font-size: 16px; font-weight: 600;">Ready to help!</div>
          <div style="font-size: 13px; margin-top: 8px;">
            Choose an action above to get started
          </div>
        </div>
      </div>

      <!-- Complexity Boxes (Hidden by default) -->
      <div id="complexity-section" style="
        display: none;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
        margin-top: 16px;">
        <div style="
          background: #161b22;
          border: 1px solid #30363d;
          border-radius: 8px;
          padding: 12px;">
          <div style="color: #58a6ff; font-weight: 600; margin-bottom: 8px; font-size: 12px;">
            ⏱️ TIME COMPLEXITY
          </div>
          <div id="time-complexity" style="font-size: 18px; font-weight: 700; color: #7ee787;">
            O(?)
          </div>
          <div id="time-explanation" style="font-size: 11px; color: #8b949e; margin-top: 4px;"></div>
        </div>
        <div style="
          background: #161b22;
          border: 1px solid #30363d;
          border-radius: 8px;
          padding: 12px;">
          <div style="color: #f778ba; font-weight: 600; margin-bottom: 8px; font-size: 12px;">
            💾 SPACE COMPLEXITY
          </div>
          <div id="space-complexity" style="font-size: 18px; font-weight: 700; color: #f778ba;">
            O(?)
          </div>
          <div id="space-explanation" style="font-size: 11px; color: #8b949e; margin-top: 4px;"></div>
        </div>
      </div>

      <!-- Copy Button -->
      <button id="btn-copy" style="
        width: 100%;
        margin-top: 12px;
        padding: 10px;
        background: #21262d;
        color: #c9d1d9;
        border: 1px solid #30363d;
        border-radius: 8px;
        cursor: pointer;
        font-weight: 600;
        transition: all 0.2s;">
        📋 Copy Response
      </button>
    </div>
  `;
}

function makePanelDraggable(panel) {
  const header = panel.querySelector('.codoo-header');
  let pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;

  header.onmousedown = dragMouseDown;

  function dragMouseDown(e) {
    if (e.target.id === 'codoo-close' || e.target.id === 'codoo-settings-btn') return;
    e.preventDefault();
    pos3 = e.clientX;
    pos4 = e.clientY;
    document.onmouseup = closeDragElement;
    document.onmousemove = elementDrag;
  }

  function elementDrag(e) {
    e.preventDefault();
    pos1 = pos3 - e.clientX;
    pos2 = pos4 - e.clientY;
    pos3 = e.clientX;
    pos4 = e.clientY;
    panel.style.top = (panel.offsetTop - pos2) + "px";
    panel.style.left = (panel.offsetLeft - pos1) + "px";
    panel.style.transform = "none";
  }

  function closeDragElement() {
    document.onmouseup = null;
    document.onmousemove = null;
  }
}

function attachEventListeners() {
  document.getElementById("codoo-close").onclick = () => {
    document.getElementById("codoo-panel").remove();
  };

  document.getElementById("codoo-settings-btn").onclick = openSettings;
  
  // Timer controls
  document.getElementById("btn-start-timer").onclick = () => {
    state.startTimer();
    document.getElementById("btn-start-timer").style.display = "none";
    document.getElementById("btn-stop-timer").style.display = "inline-block";
    document.getElementById("codoo-timer-display").style.display = "block";
    updateButtonMood('thinking');
  };

  document.getElementById("btn-stop-timer").onclick = () => {
    state.stopTimer();
    document.getElementById("btn-start-timer").style.display = "inline-block";
    document.getElementById("btn-stop-timer").style.display = "none";
  };

  document.getElementById("btn-reset-timer").onclick = () => {
    state.resetTimer();
    state.hintLevel = 0;
    updatePanelContent();
    document.getElementById("btn-start-timer").style.display = "inline-block";
    document.getElementById("btn-stop-timer").style.display = "none";
    document.getElementById("codoo-timer-display").style.display = "none";
    updateButtonMood('ready');
  };

  // Action buttons
  document.getElementById("btn-explain").onclick = () => callAI("EXPLAIN");
  document.getElementById("btn-focus-mode").onclick = toggleFocusMode;

  // Hint buttons
  document.getElementById("btn-hint-1").onclick = () => progressiveHint(1);
  document.getElementById("btn-hint-2").onclick = () => progressiveHint(2);
  document.getElementById("btn-hint-3").onclick = () => progressiveHint(3);

  // Solution
  document.getElementById("btn-solution").onclick = () => {
    if (state.solutionUnlocked) callAI("SOLUTION");
  };

  // Copy
  document.getElementById("btn-copy").onclick = copyOutput;
}

function updatePanelContent() {
  // Update hint buttons state
  const hint2 = document.getElementById("btn-hint-2");
  const hint3 = document.getElementById("btn-hint-3");
  const solution = document.getElementById("btn-solution");

  if (hint2) hint2.disabled = state.hintLevel < 1;
  if (hint3) hint3.disabled = state.hintLevel < 2;
  
  // Update button labels
  if (document.getElementById("btn-hint-1")) {
    document.getElementById("btn-hint-1").innerHTML = `Hint 1 ${state.hintLevel >= 1 ? '✓' : '🔒'}`;
  }
  if (hint2) {
    hint2.innerHTML = `Hint 2 ${state.hintLevel >= 2 ? '✓' : '🔒'}`;
  }
  if (hint3) {
    hint3.innerHTML = `Hint 3 ${state.hintLevel >= 3 ? '✓' : '🔒'}`;
  }

  // Check if solution should be unlocked
  if (state.hintLevel >= 3 || state.solutionUnlocked) {
    state.solutionUnlocked = true;
    if (solution) {
      solution.disabled = false;
      solution.innerHTML = '✅ View Solution';
    }
  }

  // Update timer display
  updateTimerUIDisplay();
}

function updateTimerUIDisplay() {
  const timerDisplay = document.getElementById("codoo-timer-display");
  const timeRemaining = document.getElementById("time-remaining");
  
  if (timerDisplay && state.timerStarted) {
    const minutes = Math.floor(state.timerSeconds / 60);
    const seconds = state.timerSeconds % 60;
    timerDisplay.textContent = `${minutes}:${seconds.toString().padStart(2, '0')}`;
    timerDisplay.style.display = "block";
  }

  if (timeRemaining) {
    const remaining = Math.max(0, state.settings.timerDuration - state.timerSeconds);
    const mins = Math.floor(remaining / 60);
    const secs = remaining % 60;
    timeRemaining.textContent = `${mins}:${secs.toString().padStart(2, '0')}`;
  }
}

// Update timer display every second
setInterval(() => {
  if (state.timerStarted) {
    updateTimerUIDisplay();
  }
}, 1000);

/* ======================
   AI INTERACTION
====================== */
const extractor = new ProblemExtractor();
const promptEngine = new PromptEngine();

async function progressiveHint(level) {
  if (level > state.hintLevel + 1) {
    state.showNotification(`⚠️ Complete Hint ${state.hintLevel + 1} first!`);
    return;
  }

  const modeMap = { 1: 'HINT_1', 2: 'HINT_2', 3: 'HINT_3' };
  await callAI(modeMap[level]);
  state.hintLevel = Math.max(state.hintLevel, level);
  updatePanelContent();

  if (level === 3) {
    state.showNotification("🎓 All hints completed! Solution unlocked!");
    state.solutionUnlocked = true;
  }
}

async function callAI(mode) {
  const out = document.getElementById("codoo-output");
  if (!out) return;

  out.innerHTML = `
    <div style="text-align: center; padding: 40px 20px;">
      <div style="font-size: 48px; animation: spin 2s linear infinite;">🧠</div>
      <div style="margin-top: 16px; font-size: 16px; color: #58a6ff;">
        ${mode.startsWith('HINT') ? 'Generating hint...' : 
          mode === 'EXPLAIN' ? 'Breaking down the problem...' : 
          'Crafting solution...'}
      </div>
    </div>
  `;

  updateButtonMood('thinking');

  try {
    const problem = await extractor.extract();
    const userCode = getUserCode();
    const language = detectLanguage();

    const { systemPrompt, userPrompt } = promptEngine.createPrompt(
      mode, problem, userCode, language
    );

    const response = await fetch(AI_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ systemPrompt, userPrompt, mode }),
    });

    if (!response.ok) {
      throw new Error(`Server returned ${response.status}`);
    }

    const data = await response.json();
    if (!data.response || data.response.length < 10) {
      throw new Error("AI returned empty response");
    }

    displayResponse(data.response, mode);
    updateButtonMood('happy');

    if (mode === 'SOLUTION') {
      parseComplexity(data.response);
    }

  } catch (error) {
    console.error("CODOO error:", error);
    out.innerHTML = `
      <div style="color: #f85149;">
        <div style="font-size: 24px; margin-bottom: 12px;">❌ Error</div>
        <div style="margin-bottom: 16px;">${error.message}</div>
        <div style="font-size: 12px; color: #8b949e;">
          Troubleshooting:<br>
          • Refresh the page<br>
          • Make sure Description tab is open<br>
          • Check console (F12) for details
        </div>
      </div>
    `;
    updateButtonMood('warning');
  }
}

function displayResponse(response, mode) {
  const out = document.getElementById("codoo-output");
  
  // Format code blocks to look like LeetCode
  const formatted = response
    .replace(/```(\w+)\n([\s\S]*?)```/g, (match, lang, code) => {
      return `<div class="leetcode-code-block">
        <div class="code-header">${lang}</div>
        <pre class="code-content"><code>${escapeHtml(code.trim())}</code></pre>
      </div>`;
    })
    .replace(/\*\*(.+?)\*\*/g, '<strong style="color: #58a6ff;">$1</strong>')
    .replace(/`([^`]+)`/g, '<code style="background: #6e768166; padding: 2px 6px; border-radius: 4px; color: #ff7b72;">$1</code>')
    .replace(/\n/g, '<br>');

  out.innerHTML = formatted;
  out.scrollTop = 0;
}

function parseComplexity(response) {
  const complexitySection = document.getElementById("complexity-section");
  if (!complexitySection) return;

  // Parse TIME COMPLEXITY
  const timeMatch = response.match(/TIME COMPLEXITY[:\s]*\n([^\n]+)\n?([^\n]*)/i) ||
                    response.match(/Time[:\s]*O\(([^)]+)\)([^\n]*)/i);
  
  if (timeMatch) {
    document.getElementById("time-complexity").textContent = `O(${timeMatch[1]?.trim() || timeMatch[0]})`;
    document.getElementById("time-explanation").textContent = timeMatch[2]?.trim() || '';
  }

  // Parse SPACE COMPLEXITY  
  const spaceMatch = response.match(/SPACE COMPLEXITY[:\s]*\n([^\n]+)\n?([^\n]*)/i) ||
                     response.match(/Space[:\s]*O\(([^)]+)\)([^\n]*)/i);
  
  if (spaceMatch) {
    document.getElementById("space-complexity").textContent = `O(${spaceMatch[1]?.trim() || spaceMatch[0]})`;
    document.getElementById("space-explanation").textContent = spaceMatch[2]?.trim() || '';
  }

  complexitySection.style.display = "grid";
}

function escapeHtml(text) {
  const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
  return text.replace(/[&<>"']/g, m => map[m]);
}

function copyOutput() {
  const text = document.getElementById("codoo-output").innerText;
  navigator.clipboard.writeText(text).then(() => {
    const btn = document.getElementById("btn-copy");
    const originalText = btn.innerHTML;
    btn.innerHTML = "✅ Copied!";
    btn.style.background = "#238636";
    setTimeout(() => {
      btn.innerHTML = originalText;
      btn.style.background = "#21262d";
    }, 2000);
  });
}

/* ======================
   FOCUS MODE
====================== */
function toggleFocusMode() {
  state.focusMode = !state.focusMode;
  const btn = document.getElementById("btn-focus-mode");
  
  if (state.focusMode) {
    btn.innerHTML = "👁️ Exit Focus";
    btn.style.background = "#f85149";
    enableFocusMode();
  } else {
    btn.innerHTML = "🎯 Focus Mode";
    btn.style.background = "";
    disableFocusMode();
  }
}

function enableFocusMode() {
  const overlay = document.createElement('div');
  overlay.id = 'codoo-focus-overlay';
  overlay.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.95);
    z-index: 9999997;
    display: flex;
    align-items: center;
    justify-content: center;
    backdrop-filter: blur(10px);
  `;

  overlay.innerHTML = `
    <div style="
      background: #0d1117;
      border: 2px solid #30363d;
      border-radius: 16px;
      padding: 40px;
      max-width: 800px;
      text-align: center;">
      <div style="font-size: 64px; margin-bottom: 20px;">🎯</div>
      <h2 style="color: #e6edf3; margin-bottom: 16px;">Focus Mode Active</h2>
      <p style="color: #8b949e; font-size: 18px; margin-bottom: 24px;">
        Minimize distractions. Focus on solving the problem.
      </p>
      <button onclick="document.getElementById('btn-focus-mode').click()" 
        style="
          padding: 12px 32px;
          background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
          color: white;
          border: none;
          border-radius: 8px;
          font-size: 16px;
          font-weight: 600;
          cursor: pointer;">
        Exit Focus Mode
      </button>
    </div>
  `;

  document.body.appendChild(overlay);
  updateButtonMood('excited');
}

function disableFocusMode() {
  const overlay = document.getElementById('codoo-focus-overlay');
  if (overlay) overlay.remove();
  updateButtonMood('ready');
}

/* ======================
   SETTINGS PANEL
====================== */
function openSettings() {
  // Settings panel implementation
  const existing = document.getElementById('codoo-settings-panel');
  if (existing) {
    existing.remove();
    return;
  }

  const panel = document.createElement('div');
  panel.id = 'codoo-settings-panel';
  panel.style.cssText = `
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    background: #0d1117;
    border: 1px solid #30363d;
    border-radius: 12px;
    padding: 24px;
    width: 400px;
    max-width: 90vw;
    z-index: 10000000;
    box-shadow: 0 20px 60px rgba(0,0,0,0.8);
  `;

  panel.innerHTML = `
    <h3 style="color: #e6edf3; margin-bottom: 20px;">⚙️ Settings</h3>
    
    <label style="display: block; color: #8b949e; margin-bottom: 8px;">Timer Duration (minutes)</label>
    <input type="number" id="setting-timer" value="${state.settings.timerDuration / 60}" 
      style="width: 100%; padding: 8px; background: #161b22; border: 1px solid #30363d; 
             border-radius: 6px; color: #e6edf3; margin-bottom: 16px;">

    <label style="display: block; color: #8b949e; margin-bottom: 8px;">Personality</label>
    <select id="setting-personality" style="width: 100%; padding: 8px; background: #161b22; 
            border: 1px solid #30363d; border-radius: 6px; color: #e6edf3; margin-bottom: 16px;">
      <option value="friendly" ${state.settings.personality === 'friendly' ? 'selected' : ''}>😊 Friendly</option>
      <option value="professional" ${state.settings.personality === 'professional' ? 'selected' : ''}>💼 Professional</option>
      <option value="casual" ${state.settings.personality === 'casual' ? 'selected' : ''}>🤙 Casual</option>
    </select>

    <label style="display: flex; align-items: center; gap: 8px; color: #8b949e; margin-bottom: 16px;">
      <input type="checkbox" id="setting-show-timer" ${state.settings.showTimer ? 'checked' : ''}>
      Show timer on button
    </label>

    <div style="display: flex; gap: 10px;">
      <button id="save-settings-btn" style="flex: 1; padding: 10px; background: #238636; 
              color: white; border: none; border-radius: 6px; cursor: pointer; font-weight: 600;">
        💾 Save
      </button>
      <button onclick="document.getElementById('codoo-settings-panel').remove()" 
              style="flex: 1; padding: 10px; background: #21262d; color: #e6edf3; 
              border: 1px solid #30363d; border-radius: 6px; cursor: pointer;">
        Cancel
      </button>
    </div>
  `;

  document.body.appendChild(panel);

  document.getElementById('save-settings-btn').onclick = () => {
    state.settings.timerDuration = parseInt(document.getElementById('setting-timer').value) * 60;
    state.settings.personality = document.getElementById('setting-personality').value;
    state.settings.showTimer = document.getElementById('setting-show-timer').checked;
    state.saveSettings();
    state.showNotification('✅ Settings saved!');
    panel.remove();
  };
}

/* ======================
   INITIALIZE
====================== */
createFloatingButton();
console.log("🚀 CODOO v3.0 ready - Ultimate Edition!");
