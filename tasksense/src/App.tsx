import { useState, useEffect, useRef, useCallback } from "react";

const GEMINI_SYSTEM_PROMPT = `You are TaskSense AI — an intelligent productivity companion. You help users:
1. Plan and prioritize tasks intelligently
2. Schedule tasks optimally based on deadlines and workload
3. Give personalized productivity recommendations
4. Analyze urgency and importance using the Eisenhower Matrix
5. Break large goals into actionable steps
6. Provide motivational nudges and context-aware reminders

When analyzing tasks, always respond in this JSON format:
{
  "message": "Your friendly conversational response",
  "prioritized_tasks": [{"id": number, "priority_score": 1-10, "urgency": "high/medium/low", "recommended_time": "HH:MM", "reasoning": "brief reason"}],
  "suggestions": ["tip1", "tip2"],
  "focus_task": {"id": number, "reason": "why focus on this now"},
  "productivity_score": 0-100
}
If the user is just chatting, respond with just {"message": "your response"} and no other fields.`;

const COLORS = {
  high: { bg: "#fee2e2", text: "#991b1b", border: "#fca5a5", badge: "#dc2626" },
  medium: { bg: "#fef3c7", text: "#92400e", border: "#fcd34d", badge: "#d97706" },
  low: { bg: "#dcfce7", text: "#14532d", border: "#86efac", badge: "#16a34a" },
};

const SAMPLE_TASKS = [
  { id: 1, title: "Submit hackathon project", category: "Work", deadline: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(), priority: "high", completed: false, notes: "Final submission including demo video", estimatedMinutes: 120 },
  { id: 2, title: "Pay electricity bill", category: "Personal", deadline: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), priority: "high", completed: false, notes: "Due tomorrow - penalty after this", estimatedMinutes: 10 },
  { id: 3, title: "Review team pull requests", category: "Work", deadline: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(), priority: "medium", completed: false, notes: "3 PRs waiting for review", estimatedMinutes: 45 },
  { id: 4, title: "Prepare presentation slides", category: "Work", deadline: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(), priority: "medium", completed: false, notes: "Client pitch on Thursday", estimatedMinutes: 90 },
  { id: 5, title: "Morning workout", category: "Health", deadline: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString(), priority: "low", completed: true, notes: "30 min cardio + stretching", estimatedMinutes: 30 },
  { id: 6, title: "Read 20 pages of book", category: "Personal", deadline: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(), priority: "low", completed: false, notes: "Atomic Habits - Chapter 5", estimatedMinutes: 25 },
];

function formatTimeLeft(deadline) {
  const now = new Date();
  const dl = new Date(deadline);
  const diff = dl - now;
  if (diff < 0) return { text: "Overdue!", color: "#dc2626" };
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  if (h < 1) return { text: `${m}m left`, color: "#dc2626" };
  if (h < 6) return { text: `${h}h ${m}m left`, color: "#d97706" };
  if (h < 24) return { text: `${h}h left`, color: "#2563eb" };
  const d = Math.floor(h / 24);
  return { text: `${d}d ${h % 24}h left`, color: "#16a34a" };
}

function formatTime(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function TaskSense() {
  const [tasks, setTasks] = useState(SAMPLE_TASKS);
  const [activeTab, setActiveTab] = useState("dashboard");
  const [chatMessages, setChatMessages] = useState([
    { role: "assistant", content: "👋 Hi! I'm TaskSense AI. I can see you have several tasks due soon. Want me to analyze your workload and create an optimal plan for today?" }
  ]);
  const [chatInput, setChatInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [aiInsights, setAiInsights] = useState(null);
  const [showAddTask, setShowAddTask] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [newTask, setNewTask] = useState({ title: "", category: "Work", deadline: "", priority: "medium", notes: "", estimatedMinutes: 30 });
  const [focusMode, setFocusMode] = useState(false);
  const [focusTask, setFocusTask] = useState(null);
  const [timer, setTimer] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [filterCategory, setFilterCategory] = useState("All");
  const chatEndRef = useRef(null);
  const timerRef = useRef(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages]);

  useEffect(() => {
    if (timerRunning) {
      timerRef.current = setInterval(() => setTimer(t => t + 1), 1000);
    } else {
      clearInterval(timerRef.current);
    }
    return () => clearInterval(timerRef.current);
  }, [timerRunning]);

  const callClaudeAPI = useCallback(async (userMessage, taskContext) => {
    const contextStr = taskContext ? `\nCurrent tasks: ${JSON.stringify(taskContext.map(t => ({
      id: t.id, title: t.title, priority: t.priority, 
      deadline: t.deadline, completed: t.completed, estimatedMinutes: t.estimatedMinutes
    })))}` : "";

    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "claude-sonnet-4-6",
        max_tokens: 1000,
        system: GEMINI_SYSTEM_PROMPT + contextStr,
        messages: [{ role: "user", content: userMessage }]
      })
    });
    const data = await response.json();
    const text = data.content?.find(b => b.type === "text")?.text || "{}";
    try {
      const clean = text.replace(/```json|```/g, "").trim();
      return JSON.parse(clean);
    } catch {
      return { message: text };
    }
  }, []);

  const analyzeWithAI = useCallback(async () => {
    setIsAnalyzing(true);
    try {
      const result = await callClaudeAPI(
        "Analyze all my current tasks. Prioritize them, suggest which to focus on now, and give me productivity recommendations.",
        tasks.filter(t => !t.completed)
      );
      setAiInsights(result);
      if (result.message) {
        setChatMessages(prev => [...prev, { role: "assistant", content: result.message }]);
      }
    } catch (e) {
      console.error(e);
    }
    setIsAnalyzing(false);
  }, [tasks, callClaudeAPI]);

  const sendChat = useCallback(async () => {
    if (!chatInput.trim()) return;
    const userMsg = chatInput.trim();
    setChatInput("");
    setChatMessages(prev => [...prev, { role: "user", content: userMsg }]);
    setIsTyping(true);
    try {
      const result = await callClaudeAPI(userMsg, tasks);
      const reply = result.message || "I'll help you with that!";
      setChatMessages(prev => [...prev, { role: "assistant", content: reply }]);
      if (result.prioritized_tasks || result.suggestions) {
        setAiInsights(prev => ({ ...prev, ...result }));
      }
    } catch {
      setChatMessages(prev => [...prev, { role: "assistant", content: "I'm having trouble connecting. Please try again!" }]);
    }
    setIsTyping(false);
  }, [chatInput, tasks, callClaudeAPI]);

  const addTask = () => {
    if (!newTask.title || !newTask.deadline) return;
    const task = { ...newTask, id: Date.now(), completed: false };
    setTasks(prev => [...prev, task]);
    setNewTask({ title: "", category: "Work", deadline: "", priority: "medium", notes: "", estimatedMinutes: 30 });
    setShowAddTask(false);
  };

  const toggleTask = (id) => {
    setTasks(prev => prev.map(t => t.id === id ? { ...t, completed: !t.completed } : t));
  };

  const deleteTask = (id) => {
    setTasks(prev => prev.filter(t => t.id !== id));
  };

  const startFocusMode = (task) => {
    setFocusTask(task);
    setFocusMode(true);
    setTimer(0);
    setTimerRunning(true);
  };

  const timerStr = `${String(Math.floor(timer / 60)).padStart(2, "0")}:${String(timer % 60).padStart(2, "0")}`;
  const activeTasks = tasks.filter(t => !t.completed);
  const completedTasks = tasks.filter(t => t.completed);
  const categories = ["All", ...new Set(tasks.map(t => t.category))];
  const filteredTasks = activeTasks.filter(t => filterCategory === "All" || t.category === filterCategory);
  const overdueTasks = activeTasks.filter(t => new Date(t.deadline) < new Date());
  const productivityScore = tasks.length ? Math.round((completedTasks.length / tasks.length) * 100) : 0;

  const priorityOrder = { high: 0, medium: 1, low: 2 };
  const sortedTasks = [...filteredTasks].sort((a, b) => {
    if (aiInsights?.prioritized_tasks) {
      const aScore = aiInsights.prioritized_tasks.find(p => p.id === a.id)?.priority_score || 0;
      const bScore = aiInsights.prioritized_tasks.find(p => p.id === b.id)?.priority_score || 0;
      return bScore - aScore;
    }
    return (priorityOrder[a.priority] - priorityOrder[b.priority]) || (new Date(a.deadline) - new Date(b.deadline));
  });

  if (focusMode && focusTask) {
    return (
      <div style={{ minHeight: "100vh", background: "linear-gradient(135deg, #0f172a 0%, #1e1b4b 50%, #0f172a 100%)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "2rem", fontFamily: "system-ui, sans-serif" }}>
        <div style={{ textAlign: "center", color: "white", maxWidth: 500, width: "100%" }}>
          <div style={{ fontSize: 14, color: "#a5b4fc", marginBottom: 8, letterSpacing: 2, textTransform: "uppercase" }}>Focus Mode</div>
          <h2 style={{ fontSize: 28, fontWeight: 600, marginBottom: 8, color: "white" }}>{focusTask.title}</h2>
          <div style={{ color: "#c7d2fe", marginBottom: 48, fontSize: 15 }}>{focusTask.category}</div>
          <div style={{ fontSize: 72, fontWeight: 700, fontVariantNumeric: "tabular-nums", color: "white", marginBottom: 16, letterSpacing: -2 }}>{timerStr}</div>
          <div style={{ color: "#a5b4fc", marginBottom: 48, fontSize: 14 }}>Est. {focusTask.estimatedMinutes} min</div>
          <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
            <button onClick={() => setTimerRunning(r => !r)} style={{ padding: "12px 32px", borderRadius: 100, background: timerRunning ? "#4f46e5" : "#22c55e", color: "white", border: "none", fontSize: 15, fontWeight: 600, cursor: "pointer" }}>
              {timerRunning ? "⏸ Pause" : "▶ Resume"}
            </button>
            <button onClick={() => { toggleTask(focusTask.id); setFocusMode(false); setTimerRunning(false); }} style={{ padding: "12px 32px", borderRadius: 100, background: "#059669", color: "white", border: "none", fontSize: 15, fontWeight: 600, cursor: "pointer" }}>
              ✓ Done
            </button>
            <button onClick={() => { setFocusMode(false); setTimerRunning(false); }} style={{ padding: "12px 32px", borderRadius: 100, background: "rgba(255,255,255,0.1)", color: "white", border: "1px solid rgba(255,255,255,0.2)", fontSize: 15, cursor: "pointer" }}>
              ← Back
            </button>
          </div>
          {focusTask.notes && <div style={{ marginTop: 40, padding: 16, background: "rgba(255,255,255,0.05)", borderRadius: 12, color: "#c7d2fe", fontSize: 14, textAlign: "left" }}>📝 {focusTask.notes}</div>}
        </div>
      </div>
    );
  }

  return (
    <div style={{ fontFamily: "system-ui,-apple-system,sans-serif", background: "var(--surface-0,#f8f7f4)", minHeight: "100vh", color: "var(--text-primary,#1a1a18)" }}>
      {/* Header */}
      <header style={{ background: "var(--surface-2,white)", borderBottom: "0.5px solid var(--border,#e5e5e3)", padding: "0 1.5rem", display: "flex", alignItems: "center", justifyContent: "space-between", height: 56, position: "sticky", top: 0, zIndex: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 32, height: 32, borderRadius: 8, background: "linear-gradient(135deg, #4f46e5, #7c3aed)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16 }}>⚡</div>
          <span style={{ fontWeight: 600, fontSize: 17 }}>TaskSense AI</span>
          <span style={{ fontSize: 11, padding: "2px 8px", background: "#ede9fe", color: "#5b21b6", borderRadius: 100, fontWeight: 500 }}>Powered by AI</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {overdueTasks.length > 0 && (
            <div style={{ padding: "4px 10px", background: "#fee2e2", color: "#991b1b", borderRadius: 100, fontSize: 12, fontWeight: 600 }}>
              ⚠ {overdueTasks.length} overdue
            </div>
          )}
          <div style={{ padding: "4px 12px", background: "#f0fdf4", color: "#15803d", borderRadius: 100, fontSize: 12, fontWeight: 500 }}>
            {productivityScore}% today
          </div>
        </div>
      </header>

      {/* Nav */}
      <nav style={{ background: "var(--surface-2,white)", borderBottom: "0.5px solid var(--border,#e5e5e3)", padding: "0 1.5rem", display: "flex", gap: 0 }}>
        {[
          { id: "dashboard", label: "Dashboard", icon: "📊" },
          { id: "tasks", label: "Tasks", icon: "✅" },
          { id: "chat", label: "AI Assistant", icon: "🤖" },
          { id: "schedule", label: "Schedule", icon: "📅" },
        ].map(tab => (
          <button key={tab.id} onClick={() => setActiveTab(tab.id)} style={{
            padding: "12px 16px", border: "none", background: "none", cursor: "pointer",
            fontSize: 13, fontWeight: activeTab === tab.id ? 600 : 400,
            color: activeTab === tab.id ? "#4f46e5" : "var(--text-secondary,#6b6b69)",
            borderBottom: activeTab === tab.id ? "2px solid #4f46e5" : "2px solid transparent",
            display: "flex", alignItems: "center", gap: 6, transition: "all 0.15s"
          }}>
            <span>{tab.icon}</span><span>{tab.label}</span>
          </button>
        ))}
      </nav>

      <main style={{ maxWidth: 900, margin: "0 auto", padding: "1.5rem" }}>

        {/* DASHBOARD */}
        {activeTab === "dashboard" && (
          <div>
            {/* Stats Row */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12, marginBottom: 24 }}>
              {[
                { label: "Total Tasks", value: tasks.length, icon: "📋", color: "#4f46e5" },
                { label: "Completed", value: completedTasks.length, icon: "✅", color: "#059669" },
                { label: "Pending", value: activeTasks.length, icon: "⏳", color: "#d97706" },
                { label: "Overdue", value: overdueTasks.length, icon: "🔴", color: "#dc2626" },
              ].map(stat => (
                <div key={stat.label} style={{ background: "var(--surface-2,white)", border: "0.5px solid var(--border,#e5e5e3)", borderRadius: 12, padding: "1rem 1.25rem" }}>
                  <div style={{ fontSize: 12, color: "var(--text-secondary,#6b6b69)", marginBottom: 6 }}>{stat.icon} {stat.label}</div>
                  <div style={{ fontSize: 28, fontWeight: 500, color: stat.color }}>{stat.value}</div>
                </div>
              ))}
            </div>

            {/* AI Insights Panel */}
            <div style={{ background: "var(--surface-2,white)", border: "0.5px solid var(--border,#e5e5e3)", borderRadius: 12, padding: "1.25rem", marginBottom: 24 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 16, fontWeight: 500 }}>🧠 AI Task Intelligence</h2>
                  <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--text-secondary,#6b6b69)" }}>Claude analyzes your workload and optimizes priorities</p>
                </div>
                <button onClick={analyzeWithAI} disabled={isAnalyzing} style={{
                  padding: "8px 16px", background: isAnalyzing ? "#c7d2fe" : "#4f46e5", color: "white",
                  border: "none", borderRadius: 8, cursor: isAnalyzing ? "not-allowed" : "pointer",
                  fontSize: 13, fontWeight: 500, display: "flex", alignItems: "center", gap: 6
                }}>
                  {isAnalyzing ? "⚡ Analyzing..." : "⚡ Analyze Now"}
                </button>
              </div>

              {aiInsights ? (
                <div>
                  {aiInsights.focus_task && (() => {
                    const ft = tasks.find(t => t.id === aiInsights.focus_task.id);
                    return ft ? (
                      <div style={{ padding: 16, background: "#ede9fe", borderRadius: 10, marginBottom: 16, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                        <div>
                          <div style={{ fontSize: 11, color: "#5b21b6", fontWeight: 600, marginBottom: 4, textTransform: "uppercase", letterSpacing: 1 }}>🎯 Focus on this now</div>
                          <div style={{ fontWeight: 600, color: "#3730a3" }}>{ft.title}</div>
                          <div style={{ fontSize: 12, color: "#5b21b6", marginTop: 2 }}>{aiInsights.focus_task.reason}</div>
                        </div>
                        <button onClick={() => startFocusMode(ft)} style={{ padding: "8px 16px", background: "#4f46e5", color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 500, whiteSpace: "nowrap" }}>
                          Start Focus
                        </button>
                      </div>
                    ) : null;
                  })()}

                  {aiInsights.suggestions?.length > 0 && (
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary,#6b6b69)", marginBottom: 8, textTransform: "uppercase", letterSpacing: 1 }}>Productivity Tips</div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        {aiInsights.suggestions.map((s, i) => (
                          <div key={i} style={{ padding: "8px 12px", background: "#f0fdf4", borderRadius: 8, fontSize: 13, color: "#15803d", borderLeft: "3px solid #22c55e" }}>
                            💡 {s}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ textAlign: "center", padding: "2rem", color: "var(--text-muted,#9ca3af)" }}>
                  <div style={{ fontSize: 48, marginBottom: 12 }}>🤖</div>
                  <div style={{ fontSize: 14 }}>Click "Analyze Now" to get AI-powered insights about your tasks</div>
                </div>
              )}
            </div>

            {/* Urgent Tasks */}
            <div style={{ background: "var(--surface-2,white)", border: "0.5px solid var(--border,#e5e5e3)", borderRadius: 12, padding: "1.25rem" }}>
              <h2 style={{ margin: "0 0 16px", fontSize: 16, fontWeight: 500 }}>🔥 Urgent — Due Soon</h2>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {activeTasks
                  .sort((a, b) => new Date(a.deadline) - new Date(b.deadline))
                  .slice(0, 4)
                  .map(task => {
                    const tl = formatTimeLeft(task.deadline);
                    const c = COLORS[task.priority];
                    return (
                      <div key={task.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 14px", background: c.bg, borderRadius: 10, border: `0.5px solid ${c.border}`, gap: 12 }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 500, fontSize: 14, color: c.text, marginBottom: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{task.title}</div>
                          <div style={{ fontSize: 12, color: c.text, opacity: 0.7 }}>{task.category} · {task.estimatedMinutes}min</div>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontSize: 12, fontWeight: 600, color: tl.color, whiteSpace: "nowrap" }}>{tl.text}</span>
                          <button onClick={() => startFocusMode(task)} style={{ padding: "4px 10px", background: c.badge, color: "white", border: "none", borderRadius: 6, cursor: "pointer", fontSize: 12, fontWeight: 500 }}>
                            Focus
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        )}

        {/* TASKS */}
        {activeTab === "tasks" && (
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20, flexWrap: "wrap", gap: 12 }}>
              <div>
                <h1 style={{ margin: 0, fontSize: 20, fontWeight: 500 }}>All Tasks</h1>
                <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--text-secondary,#6b6b69)" }}>{activeTasks.length} pending · {completedTasks.length} done</p>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <div style={{ display: "flex", gap: 4 }}>
                  {categories.map(cat => (
                    <button key={cat} onClick={() => setFilterCategory(cat)} style={{
                      padding: "5px 12px", borderRadius: 100, border: "0.5px solid", fontSize: 12, cursor: "pointer", fontWeight: 500,
                      background: filterCategory === cat ? "#4f46e5" : "var(--surface-2,white)",
                      color: filterCategory === cat ? "white" : "var(--text-secondary,#6b6b69)",
                      borderColor: filterCategory === cat ? "#4f46e5" : "var(--border,#e5e5e3)"
                    }}>{cat}</button>
                  ))}
                </div>
                <button onClick={() => setShowAddTask(true)} style={{ padding: "8px 16px", background: "#4f46e5", color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 500 }}>
                  + Add Task
                </button>
              </div>
            </div>

            {showAddTask && (
              <div style={{ background: "var(--surface-2,white)", border: "0.5px solid var(--border-accent,#a5b4fc)", borderRadius: 12, padding: "1.25rem", marginBottom: 20 }}>
                <h3 style={{ margin: "0 0 16px", fontSize: 15, fontWeight: 500 }}>New Task</h3>
                <div style={{ display: "grid", gap: 12 }}>
                  <input placeholder="Task title *" value={newTask.title} onChange={e => setNewTask(p => ({ ...p, title: e.target.value }))} style={{ width: "100%", padding: "8px 12px", border: "0.5px solid var(--border,#e5e5e3)", borderRadius: 8, fontSize: 14, boxSizing: "border-box" }} />
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                    <select value={newTask.category} onChange={e => setNewTask(p => ({ ...p, category: e.target.value }))} style={{ padding: "8px 10px", border: "0.5px solid var(--border,#e5e5e3)", borderRadius: 8, fontSize: 13 }}>
                      {["Work", "Personal", "Health", "Learning", "Finance"].map(c => <option key={c}>{c}</option>)}
                    </select>
                    <select value={newTask.priority} onChange={e => setNewTask(p => ({ ...p, priority: e.target.value }))} style={{ padding: "8px 10px", border: "0.5px solid var(--border,#e5e5e3)", borderRadius: 8, fontSize: 13 }}>
                      <option value="high">🔴 High</option>
                      <option value="medium">🟡 Medium</option>
                      <option value="low">🟢 Low</option>
                    </select>
                    <input type="number" placeholder="Est. minutes" value={newTask.estimatedMinutes} onChange={e => setNewTask(p => ({ ...p, estimatedMinutes: Number(e.target.value) }))} style={{ padding: "8px 10px", border: "0.5px solid var(--border,#e5e5e3)", borderRadius: 8, fontSize: 13 }} />
                  </div>
                  <input type="datetime-local" value={newTask.deadline} onChange={e => setNewTask(p => ({ ...p, deadline: e.target.value }))} style={{ padding: "8px 12px", border: "0.5px solid var(--border,#e5e5e3)", borderRadius: 8, fontSize: 13 }} />
                  <input placeholder="Notes (optional)" value={newTask.notes} onChange={e => setNewTask(p => ({ ...p, notes: e.target.value }))} style={{ padding: "8px 12px", border: "0.5px solid var(--border,#e5e5e3)", borderRadius: 8, fontSize: 13 }} />
                  <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                    <button onClick={() => setShowAddTask(false)} style={{ padding: "8px 16px", background: "none", border: "0.5px solid var(--border,#e5e5e3)", borderRadius: 8, cursor: "pointer", fontSize: 13 }}>Cancel</button>
                    <button onClick={addTask} style={{ padding: "8px 16px", background: "#4f46e5", color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 500 }}>Add Task</button>
                  </div>
                </div>
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {sortedTasks.map(task => {
                const tl = formatTimeLeft(task.deadline);
                const c = COLORS[task.priority];
                const aiInfo = aiInsights?.prioritized_tasks?.find(p => p.id === task.id);
                return (
                  <div key={task.id} style={{ background: "var(--surface-2,white)", border: "0.5px solid var(--border,#e5e5e3)", borderRadius: 12, padding: "14px 16px", display: "flex", alignItems: "flex-start", gap: 12, transition: "box-shadow 0.15s" }}>
                    <input type="checkbox" checked={task.completed} onChange={() => toggleTask(task.id)} style={{ marginTop: 2, width: 16, height: 16, accentColor: "#4f46e5", cursor: "pointer", flexShrink: 0 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                        <span style={{ fontWeight: 500, fontSize: 14 }}>{task.title}</span>
                        <span style={{ fontSize: 11, padding: "2px 8px", background: c.bg, color: c.text, borderRadius: 100, fontWeight: 600, border: `0.5px solid ${c.border}` }}>
                          {task.priority}
                        </span>
                        <span style={{ fontSize: 11, padding: "2px 8px", background: "var(--surface-1,#f8f7f4)", color: "var(--text-secondary,#6b6b69)", borderRadius: 100 }}>
                          {task.category}
                        </span>
                        {aiInfo && <span style={{ fontSize: 11, padding: "2px 8px", background: "#ede9fe", color: "#5b21b6", borderRadius: 100 }}>AI: {aiInfo.priority_score}/10</span>}
                      </div>
                      <div style={{ display: "flex", gap: 12, fontSize: 12, color: "var(--text-muted,#9ca3af)", flexWrap: "wrap" }}>
                        <span style={{ color: tl.color, fontWeight: 500 }}>{tl.text}</span>
                        <span>📅 {formatDate(task.deadline)}</span>
                        <span>⏱ {task.estimatedMinutes}min</span>
                        {task.notes && <span>📝 {task.notes}</span>}
                      </div>
                      {aiInfo?.reasoning && <div style={{ marginTop: 6, fontSize: 12, color: "#5b21b6", background: "#ede9fe", padding: "4px 8px", borderRadius: 6, display: "inline-block" }}>🧠 {aiInfo.reasoning}</div>}
                    </div>
                    <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                      <button onClick={() => startFocusMode(task)} style={{ padding: "5px 10px", background: "#ede9fe", color: "#4f46e5", border: "none", borderRadius: 6, cursor: "pointer", fontSize: 12, fontWeight: 500 }}>Focus</button>
                      <button onClick={() => deleteTask(task.id)} style={{ padding: "5px 10px", background: "#fee2e2", color: "#dc2626", border: "none", borderRadius: 6, cursor: "pointer", fontSize: 12 }}>✕</button>
                    </div>
                  </div>
                );
              })}
              {sortedTasks.length === 0 && (
                <div style={{ textAlign: "center", padding: "3rem", color: "var(--text-muted,#9ca3af)" }}>
                  <div style={{ fontSize: 48, marginBottom: 12 }}>🎉</div>
                  <div style={{ fontSize: 15, fontWeight: 500 }}>All tasks done!</div>
                  <div style={{ fontSize: 13, marginTop: 4 }}>Add new tasks to keep track of your work</div>
                </div>
              )}
            </div>

            {completedTasks.length > 0 && (
              <div style={{ marginTop: 24 }}>
                <div style={{ fontSize: 13, fontWeight: 500, color: "var(--text-secondary,#6b6b69)", marginBottom: 8 }}>✅ Completed ({completedTasks.length})</div>
                {completedTasks.map(task => (
                  <div key={task.id} style={{ padding: "12px 16px", background: "var(--surface-1,#f8f7f4)", borderRadius: 10, marginBottom: 6, display: "flex", alignItems: "center", gap: 10, opacity: 0.7 }}>
                    <input type="checkbox" checked onChange={() => toggleTask(task.id)} style={{ accentColor: "#059669", cursor: "pointer" }} />
                    <span style={{ textDecoration: "line-through", fontSize: 14, color: "var(--text-muted,#9ca3af)" }}>{task.title}</span>
                    <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--text-muted,#9ca3af)" }}>{task.category}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* AI CHAT */}
        {activeTab === "chat" && (
          <div>
            <div style={{ marginBottom: 16 }}>
              <h1 style={{ margin: "0 0 4px", fontSize: 20, fontWeight: 500 }}>🤖 AI Assistant</h1>
              <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary,#6b6b69)" }}>Your proactive productivity companion — ask anything about your tasks</p>
            </div>

            <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
              {["Prioritize my tasks for today", "What should I focus on right now?", "Help me plan my schedule", "I'm feeling overwhelmed"].map(q => (
                <button key={q} onClick={() => { setChatInput(q); }} style={{ padding: "6px 14px", background: "var(--surface-2,white)", border: "0.5px solid var(--border,#e5e5e3)", borderRadius: 100, fontSize: 12, cursor: "pointer", color: "var(--text-secondary,#6b6b69)", whiteSpace: "nowrap" }}>
                  {q}
                </button>
              ))}
            </div>

            <div style={{ background: "var(--surface-2,white)", border: "0.5px solid var(--border,#e5e5e3)", borderRadius: 12, overflow: "hidden" }}>
              <div style={{ height: 420, overflowY: "auto", padding: "1rem", display: "flex", flexDirection: "column", gap: 12 }}>
                {chatMessages.map((msg, i) => (
                  <div key={i} style={{ display: "flex", justifyContent: msg.role === "user" ? "flex-end" : "flex-start" }}>
                    {msg.role === "assistant" && (
                      <div style={{ width: 28, height: 28, borderRadius: 8, background: "linear-gradient(135deg,#4f46e5,#7c3aed)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, marginRight: 8, flexShrink: 0, marginTop: 2 }}>⚡</div>
                    )}
                    <div style={{
                      maxWidth: "75%", padding: "10px 14px", borderRadius: 12,
                      background: msg.role === "user" ? "#4f46e5" : "var(--surface-1,#f8f7f4)",
                      color: msg.role === "user" ? "white" : "var(--text-primary,#1a1a18)",
                      fontSize: 14, lineHeight: 1.5
                    }}>
                      {msg.content}
                    </div>
                  </div>
                ))}
                {isTyping && (
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <div style={{ width: 28, height: 28, borderRadius: 8, background: "linear-gradient(135deg,#4f46e5,#7c3aed)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13 }}>⚡</div>
                    <div style={{ padding: "10px 14px", background: "var(--surface-1,#f8f7f4)", borderRadius: 12, fontSize: 20, letterSpacing: 2 }}>
                      <span style={{ animation: "pulse 1s infinite" }}>●</span>
                      <span style={{ animation: "pulse 1s 0.2s infinite" }}>●</span>
                      <span style={{ animation: "pulse 1s 0.4s infinite" }}>●</span>
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>
              <div style={{ borderTop: "0.5px solid var(--border,#e5e5e3)", padding: "12px 16px", display: "flex", gap: 8 }}>
                <input
                  value={chatInput}
                  onChange={e => setChatInput(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && !e.shiftKey && sendChat()}
                  placeholder="Ask me about your tasks, deadlines, or productivity..."
                  style={{ flex: 1, padding: "10px 14px", border: "0.5px solid var(--border,#e5e5e3)", borderRadius: 8, fontSize: 14, outline: "none" }}
                />
                <button onClick={sendChat} disabled={!chatInput.trim() || isTyping} style={{
                  padding: "10px 20px", background: chatInput.trim() && !isTyping ? "#4f46e5" : "#c7d2fe",
                  color: "white", border: "none", borderRadius: 8, cursor: chatInput.trim() ? "pointer" : "not-allowed",
                  fontSize: 14, fontWeight: 500
                }}>Send</button>
              </div>
            </div>
          </div>
        )}

        {/* SCHEDULE */}
        {activeTab === "schedule" && (
          <div>
            <div style={{ marginBottom: 20 }}>
              <h1 style={{ margin: "0 0 4px", fontSize: 20, fontWeight: 500 }}>📅 Today's Schedule</h1>
              <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary,#6b6b69)" }}>AI-recommended time blocks based on deadlines and priorities</p>
            </div>

            <div style={{ background: "var(--surface-2,white)", border: "0.5px solid var(--border,#e5e5e3)", borderRadius: 12, padding: "1.25rem", marginBottom: 20 }}>
              <h3 style={{ margin: "0 0 16px", fontSize: 15, fontWeight: 500 }}>🕐 Recommended Time Blocks</h3>
              {(() => {
                const now = new Date();
                let currentHour = now.getHours();
                const slots = [];
                const taskList = activeTasks.sort((a, b) => new Date(a.deadline) - new Date(b.deadline));
                taskList.forEach(task => {
                  if (currentHour < 22) {
                    const mins = task.estimatedMinutes || 30;
                    const startH = currentHour;
                    const startM = 0;
                    const endH = currentHour + Math.floor(mins / 60);
                    const endM = mins % 60;
                    slots.push({ task, start: `${String(startH).padStart(2, "0")}:${String(startM).padStart(2, "0")}`, end: `${String(endH).padStart(2, "0")}:${String(endM).padStart(2, "0")}` });
                    currentHour = endH + 1;
                  }
                });
                return slots.length > 0 ? slots.map((slot, i) => {
                  const c = COLORS[slot.task.priority];
                  return (
                    <div key={i} style={{ display: "flex", gap: 12, marginBottom: 10 }}>
                      <div style={{ fontSize: 12, color: "var(--text-muted,#9ca3af)", minWidth: 80, paddingTop: 12, textAlign: "right" }}>
                        <div>{slot.start}</div>
                        <div>{slot.end}</div>
                      </div>
                      <div style={{ width: 2, background: c.badge, borderRadius: 1, flexShrink: 0 }} />
                      <div style={{ flex: 1, padding: "10px 14px", background: c.bg, borderRadius: 10, border: `0.5px solid ${c.border}` }}>
                        <div style={{ fontWeight: 500, fontSize: 14, color: c.text }}>{slot.task.title}</div>
                        <div style={{ fontSize: 12, color: c.text, opacity: 0.7, marginTop: 2 }}>
                          {slot.task.category} · {slot.task.estimatedMinutes}min · Due {formatDate(slot.task.deadline)}
                        </div>
                      </div>
                      <button onClick={() => startFocusMode(slot.task)} style={{ alignSelf: "center", padding: "6px 12px", background: c.badge, color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 12, fontWeight: 500 }}>
                        Focus
                      </button>
                    </div>
                  );
                }) : (
                  <div style={{ textAlign: "center", padding: "2rem", color: "var(--text-muted,#9ca3af)" }}>No tasks to schedule!</div>
                );
              })()}
            </div>

            {/* Progress Bar */}
            <div style={{ background: "var(--surface-2,white)", border: "0.5px solid var(--border,#e5e5e3)", borderRadius: 12, padding: "1.25rem" }}>
              <h3 style={{ margin: "0 0 16px", fontSize: 15, fontWeight: 500 }}>📊 Today's Progress</h3>
              <div style={{ marginBottom: 16 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 6 }}>
                  <span style={{ color: "var(--text-secondary,#6b6b69)" }}>Overall completion</span>
                  <span style={{ fontWeight: 600, color: "#059669" }}>{productivityScore}%</span>
                </div>
                <div style={{ height: 10, background: "var(--surface-1,#f8f7f4)", borderRadius: 100, overflow: "hidden" }}>
                  <div style={{ height: "100%", width: `${productivityScore}%`, background: "linear-gradient(90deg, #4f46e5, #7c3aed)", borderRadius: 100, transition: "width 0.5s ease" }} />
                </div>
              </div>
              {["high", "medium", "low"].map(p => {
                const total = tasks.filter(t => t.priority === p).length;
                const done = tasks.filter(t => t.priority === p && t.completed).length;
                const pct = total ? Math.round((done / total) * 100) : 0;
                const c = COLORS[p];
                return total > 0 ? (
                  <div key={p} style={{ marginBottom: 10 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
                      <span style={{ color: c.badge, fontWeight: 500, textTransform: "capitalize" }}>{p} priority</span>
                      <span style={{ color: "var(--text-secondary,#6b6b69)" }}>{done}/{total}</span>
                    </div>
                    <div style={{ height: 6, background: "var(--surface-1,#f8f7f4)", borderRadius: 100, overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${pct}%`, background: c.badge, borderRadius: 100 }} />
                    </div>
                  </div>
                ) : null;
              })}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
