https://filthy-mummy-x5qg4gqr75pwf6qrv-8000.app.github.dev/docs#/auth/register_api_auth_register_post

For a local demo of the Moodle UI, database seed, calendar and chatbot, see [APPLY.md](APPLY.md).


├─ START-ALL.bat        ← 双击这个启动（后端 + 界面）
├─ backend\             ← FastAPI 后端 + 数据库 (Alan 的)
│    ├─ app\            路由、模型
│    ├─ app\routers\v1.py  ← 我给 React 界面写的接口层
│    └─ vtcsas.db        ← 数据库（真实数据都在这）
├─ web\                 ← Base44 导出的 React 界面（你截图那个）
│    ├─ src\            页面、组件
│    └─ node_modules\   依赖（已装好）
├─ frontend\            ← 旧的静态页面（Moodle 风格，备用）
├─ MERGE.md             ← 合并说明：哪部分是谁的
└─ 启动服务器.bat        ← 只启动后端时用


             Email	                     Password
Student	/student1@example.com	         /student1
Teacher	/teacher1@example.com	         /teacher1
