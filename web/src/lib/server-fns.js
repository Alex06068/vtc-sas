/**
 * Client-side data helpers.
 *
 * These used to be `createServerFn` RPCs. The React GUI talks to the FastAPI
 * backend with a Bearer token kept in localStorage, so the call has to happen
 * in the browser — a server function cannot see that token and always gets
 * "Not authenticated". Every helper keeps the old call shape
 * (`fn({ data: ... })`) so existing components did not need rewriting.
 */
import { localApi } from "@/api/localClient";

const payload = (arg) => (arg && typeof arg === "object" && "data" in arg ? arg.data : arg ?? {});

export const listCourses = () => localApi.courses.list();
export const listAssignments = () => localApi.assignments.list();
export const listAttendance = () => localApi.attendance.list();
export const listReminders = () => localApi.reminders.list();
export const listUsers = () => localApi.users.list();

export const createAssignment = (arg) => localApi.assignments.create(payload(arg));

export const bulkCreateAssignments = (arg) => {
  const { items } = payload(arg);
  return localApi.assignments.bulkCreate(items || []);
};

export const updateAssignment = (arg) => {
  const { id, ...patch } = payload(arg);
  return localApi.assignments.update(id, patch);
};

export const bulkUpdateAssignments = (arg) => {
  const { items } = payload(arg);
  return localApi.assignments.bulkUpdate(items || []);
};

export const deleteAssignment = (arg) => localApi.assignments.delete(payload(arg).id);

export const bulkDeleteAssignments = (arg) => {
  const { ids } = payload(arg);
  return localApi.assignments.bulkDelete(ids || []);
};

export const inviteAppUser = (arg) => localApi.users.invite(payload(arg));

export const promoteToTeacher = (arg) => localApi.users.promoteTeacher(payload(arg));

export const generateQuizQuestions = async () => {
  const result = await localApi.ai.generateQuiz();
  return Array.isArray(result) ? result : result?.questions ?? [];
};

export const askGemini = (arg) => localApi.ai.chat(payload(arg).question);
