/**
 * API client for the React GUI — talks to the original FastAPI endpoints
 * (/api/auth/*, /api/courses/*, /api/tasks/*, /api/attendance/*, /api/users/*,
 * /api/chat/*) written by the backend owner.
 *
 * Nothing is duplicated on the server: this file only translates field names.
 *   server (snake_case)  ->  GUI (camelCase)
 *   due_date / weighting     due / weight
 *   course_id                courseId
 *   is_completed             status ("Submitted" / "Not Started")
 *   role teacher/student     role admin/user
 *
 * Empty base URL = same origin, so the same build works locally, in Codespaces
 * and behind any proxy. Set VITE_API_BASE_URL only for a split deployment.
 */
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "";
const TOKEN_KEY = "vtc_sas_token";
const USER_KEY = "vtc_sas_user";

const COURSE_COLORS = ["#0F766E", "#B45309", "#7C3AED", "#0369A1", "#BE123C", "#15803D"];

// ---------------------------------------------------------------- storage
export function getToken() {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (typeof window === "undefined") return;
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
}

export function getStoredUser() {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setStoredUser(user) {
  if (typeof window === "undefined") return;
  if (user) window.localStorage.setItem(USER_KEY, JSON.stringify(user));
  else window.localStorage.removeItem(USER_KEY);
}

// ---------------------------------------------------------------- transport
async function request(path, { method = "GET", body, form = false, headers = {} } = {}) {
  const token = getToken();
  const finalHeaders = {
    ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : { "Content-Type": "application/json" }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...headers,
  };

  let payload;
  if (body !== undefined) {
    if (form) {
      payload = new URLSearchParams(body).toString();
    } else {
      payload = JSON.stringify(body);
    }
  }

  const res = await fetch(`${API_BASE_URL}${path}`, { method, headers: finalHeaders, body: payload });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { detail: text };
  }
  if (!res.ok) {
    const detail = data.detail ?? data.message ?? `HTTP ${res.status}`;
    const error = new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
    error.status = res.status;
    error.data = data;
    throw error;
  }
  return data;
}

// ---------------------------------------------------------------- mappers
const asNumber = (value) => {
  if (value === null || value === undefined || value === "") return 0;
  const num = parseFloat(String(value).replace(/[^0-9.]/g, ""));
  return Number.isFinite(num) ? num : 0;
};

const statusFromTask = (task) => (task.is_completed ? "Submitted" : "Not Started");
const titleStatus = (value) => {
  const text = String(value || "").toLowerCase();
  return { present: "Present", late: "Late", excused: "Excused", absent: "Absent" }[text] ?? "Present";
};
const roleToGui = (role) => (role === "teacher" ? "admin" : "user");
const roleToServer = (role) => (role === "admin" || role === "teacher" ? "teacher" : "student");

function mapCourse(course, index = 0) {
  return {
    id: course.id,
    code: course.code,
    name: course.name,
    credits: 3,
    instructor: course.teacher_name || "VTC Lecturer",
    scheduleDay: course.schedule_day || "",
    startTime: course.start_time || "",
    endTime: course.end_time || "",
    room: course.room || "",
    color: COURSE_COLORS[index % COURSE_COLORS.length],
  };
}

function mapTask(task) {
  return {
    id: task.id,
    title: task.title,
    courseId: task.course_id ?? null,
    type: task.category || "Assignment",
    weight: asNumber(task.weighting),
    due: task.due_date ?? null,
    status: statusFromTask(task),
    grade: null,
  };
}

function taskPayload(data = {}) {
  const payload = {};
  if (data.title !== undefined) payload.title = data.title;
  if (data.due !== undefined) payload.due_date = data.due || null;
  if (data.courseId !== undefined) payload.course_id = data.courseId ?? null;
  if (data.type !== undefined) payload.category = data.type;
  if (data.weight !== undefined) {
    const weight = asNumber(data.weight);
    payload.weighting = weight ? `${weight}%` : null;
  }
  if (data.status !== undefined) {
    payload.is_completed = ["submitted", "graded", "done", "completed"].includes(
      String(data.status).toLowerCase()
    );
  }
  return payload;
}

function mapAttendance(row) {
  return {
    id: row.id,
    date: row.date,
    status: titleStatus(row.status),
    courseId: row.course_id ?? null,
    courseCode: row.course_code || "",
  };
}

function mapUser(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    full_name: user.username,
    role: roleToGui(user.role),
    student_id: user.username,
    class_name: "IT114115",
  };
}

// ---------------------------------------------------------------- API
export const localApi = {
  courses: {
    list: async () => {
      const rows = await request("/api/courses/my");
      return (rows || []).map(mapCourse);
    },
  },

  assignments: {
    list: async () => {
      const rows = await request("/api/tasks/");
      return (rows || [])
        .map(mapTask)
        .sort((a, b) => {
          if (!a.due && !b.due) return 0;
          if (!a.due) return 1;
          if (!b.due) return -1;
          return new Date(a.due) - new Date(b.due);
        });
    },
    create: async (data) => mapTask(await request("/api/tasks/", { method: "POST", body: taskPayload(data) })),
    update: async (id, data) =>
      mapTask(await request(`/api/tasks/${encodeURIComponent(id)}`, { method: "PATCH", body: taskPayload(data) })),
    delete: async (id) => request(`/api/tasks/${encodeURIComponent(id)}`, { method: "DELETE" }),
    bulkCreate: async (items) => {
      const created = [];
      for (const item of items || []) {
        created.push(await localApi.assignments.create(item));
      }
      return created;
    },
    bulkUpdate: async (items) => {
      const updated = [];
      for (const item of items || []) {
        const { id, ...patch } = item;
        updated.push(await localApi.assignments.update(id, patch));
      }
      return updated;
    },
    bulkDelete: async (ids) => {
      for (const id of ids || []) {
        await localApi.assignments.delete(id);
      }
      return { ok: true };
    },
  },

  attendance: {
    list: async () => {
      const rows = await request("/api/attendance/records");
      return (rows || []).map(mapAttendance);
    },
  },

  reminders: {
    // No reminder table on the server: derive them from assignments due within
    // a week. Same rule the backend would apply, so no extra endpoint is needed.
    list: async () => {
      const assignments = await localApi.assignments.list();
      const now = Date.now();
      const week = 7 * 24 * 60 * 60 * 1000;
      return assignments
        .filter((item) => item.due && item.status !== "Submitted" && item.status !== "Graded")
        .filter((item) => {
          const due = new Date(item.due).getTime();
          return Number.isFinite(due) && due - now <= week;
        })
        .map((item) => ({
          id: `task-${item.id}`,
          title: item.title,
          due: item.due,
          courseCode: "",
          leadTime: new Date(item.due).getTime() - now >= 24 * 60 * 60 * 1000 ? "1 day before" : "2 hours before",
        }));
    },
  },

  users: {
    list: async () => {
      const rows = await request("/api/users/");
      return (rows || []).map(mapUser);
    },
    invite: (data) =>
      request("/api/users/invite", {
        method: "POST",
        body: {
          email: data.email,
          role: roleToServer(data.role),
          password: data.password,
        },
      }),
    promoteTeacher: (data) =>
      request("/api/users/promote", { method: "POST", body: { user_id: data?.user_id } }),
  },

  ai: {
    chat: async (question) => {
      const data = await request("/api/chat/", { method: "POST", body: { message: question } });
      return data.reply ?? data.answer ?? "Sorry, the assistant could not answer that.";
    },
    generateQuiz: async () => [],
  },

  auth: {
    hasToken: () => Boolean(getToken()),
    setToken,

    async login({ email, password, role = "student" }) {
      const username = email.trim().toLowerCase();
      const result = await request("/api/auth/login", {
        method: "POST",
        form: true,
        body: { username, password },
      });
      if (!result.access_token) throw new Error("Sign-in failed: no token returned");
      setToken(result.access_token);

      const me = await request("/api/auth/me");
      const profile = mapUser(me);
      const wantsTeacher = role === "teacher" || role === "staff";
      if (wantsTeacher && profile.role !== "admin") {
        setToken(null);
        throw new Error("This is a student account — switch to the Student tab.");
      }
      if (!wantsTeacher && profile.role === "admin") {
        setToken(null);
        throw new Error("This is a teacher account — switch to the Teacher tab.");
      }
      setStoredUser(profile);
      return { ...result, user: profile };
    },

    async register({ email, password, role = "student", full_name, student_id, class_name }) {
      const normalizedEmail = email.trim().toLowerCase();
      const username = normalizedEmail;
      const isStaff = roleToServer(role) === "teacher";
      return request("/api/auth/register", {
        method: "POST",
        body: {
          username,
          email: normalizedEmail,
          password,
          role: isStaff ? "teacher" : "student",
          full_name: full_name || username,
          student_id: student_id || username,
          class_name: class_name || "IT114115",
        },
      });
    },

    async me() {
      if (!getToken()) return null;
      try {
        const me = await request("/api/auth/me");
        const profile = mapUser(me);
        setStoredUser(profile);
        return profile;
      } catch (error) {
        if (error.status === 401 || error.status === 403) throw error;
        return getStoredUser();
      }
    },

    async resetPasswordRequest(email) {
      // The backend has no mail service yet; keep the call non-destructive.
      return { ok: true, detail: `If ${email} exists, an administrator can reset it.` };
    },

    async resetPassword() {
      throw new Error("Password reset by token is not available — ask a teacher to reset it.");
    },

    logout(redirectUrl = "/login") {
      setToken(null);
      setStoredUser(null);
      if (typeof window !== "undefined") window.location.href = redirectUrl;
    },
  },
};
