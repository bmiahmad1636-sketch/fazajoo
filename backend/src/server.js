const http = require("http");
const { Server } = require("socket.io");
const app = require("./app");
const env = require("./config/env");
const { verifyToken } = require("./utils/token");
const { validSession } = require("./services/session.service");
const { query } = require("./db/pool");

const server = http.createServer(app);
require("./services/listingImagesE2E03.cjs").schedule();


const CHAT_JOIN_WINDOW_MS =
  60 * 1000;

const CHAT_JOIN_MAX_PER_WINDOW =
  60;

const chatJoinUsage =
  new Map();

function canJoinChatRoom(
  userId
) {
  const now =
    Date.now();

  const current =
    chatJoinUsage.get(
      userId
    );

  if (
    !current ||
    now - current.windowStartedAt >=
      CHAT_JOIN_WINDOW_MS
  ) {
    chatJoinUsage.set(
      userId,
      {
        windowStartedAt: now,
        count: 1,
      }
    );

    return true;
  }

  if (
    current.count >=
    CHAT_JOIN_MAX_PER_WINDOW
  ) {
    return false;
  }

  current.count += 1;

  return true;
}

function isValidUuid(
  value
) {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value
    )
  );
}

const io = new Server(server, {
  cors: {
    origin: env.CORS_ORIGINS,
    methods: ["GET", "POST"],
    allowedHeaders: [
      "Authorization",
      "Content-Type",
    ],
  },
});

app.set("io", io);

io.use(
  async (
    socket,
    next
  ) => {
    try {
      const token =
        socket.handshake.auth
          ?.token ||
        "";

      const payload =
        verifyToken(
          token
        );

      const result =
        await query(
          `
            SELECT
              id,
              auth_version
            FROM users
            WHERE id = $1
              AND is_active = TRUE
            LIMIT 1
          `,
          [
            payload.sub,
          ]
        );

      const user =
        result.rows[0];

      if (!user) {
        throw new Error(
          "Invalid user"
        );
      }

      const tokenAuthVersion =
        Number(
          payload.authVersion
        );

      const currentAuthVersion =
        Number(
          user.auth_version
        );

      if (
        !Number.isInteger(
          tokenAuthVersion
        ) ||
        tokenAuthVersion !==
          currentAuthVersion
      ) {
        throw new Error(
          "Revoked session"
        );
      }

      if (!(await validSession(user.id,payload.sid,currentAuthVersion))) {
        throw new Error("Revoked session");
      }
      socket.sessionId=payload.sid;
      socket.authVersion=currentAuthVersion;

      socket.userId =
        user.id;

      return next();

    } catch (error) {
      console.warn(
        "Socket authentication rejected:",
        error?.message ||
          error
      );

      return next(
        new Error(
          "unauthorized"
        )
      );
    }
  }
);


io.on(
  "connection",
  (socket) => {
    // Periodically close sockets whose sessions were revoked by an HTTP logout.
    const sessionTimer=setInterval(async()=>{
      try {
        const state = await query("SELECT auth_version,is_active FROM users WHERE id=$1",[socket.userId]);
        if (!state.rows[0]?.is_active || Number(state.rows[0].auth_version)!==socket.authVersion ||
            !(await validSession(socket.userId,socket.sessionId,socket.authVersion))) socket.disconnect(true);
      } catch { socket.disconnect(true); }
    },10000);
    sessionTimer.unref?.();
    socket.on("disconnect",()=>clearInterval(sessionTimer));
    socket.join(
      `user:${socket.userId}`
    );

    socket.on(
      "chat:join",
      async (
        chatId, acknowledge
      ) => {
        try {
          if (!(await validSession(socket.userId,socket.sessionId,socket.authVersion))) {
            socket.disconnect(true);
            return;
          }
          if (
            !isValidUuid(
              chatId
            )
          ) {
            return;
          }

          if (
            !canJoinChatRoom(
              socket.userId
            )
          ) {
            console.warn(
              "Socket chat join rate limit exceeded",
              {
                userId:
                  socket.userId,
              }
            );

            return;
          }

          const result =
            await query(
              `
                SELECT id
                FROM chats
                WHERE id = $1
                  AND (
                    owner_id = $2
                    OR requester_id = $2
                  )
                LIMIT 1
              `,
              [
                chatId,
                socket.userId,
              ]
            );

          if (
            result.rows[0]
          ) {
            await socket.join(
              `chat:${chatId}`
            );
            if (typeof acknowledge === "function") acknowledge(true);
          }

        } catch (error) {
          console.error(
            "Socket chat join error:",
            error.message
          );
        }
      }
    );

    socket.on(
      "chat:leave",
      (chatId) =>
        socket.leave(
          `chat:${chatId}`
        )
    );
  }
);


require("./services/submissionE2E08.cjs").ready()
  .then(() => require("./services/featuredShowcase.service").ready()).then(() =>
  require("./services/chatLifecycleCM03.service").ensureChatLifecycle().then(()=>require("./services/enforcementE2E05.cjs").ready()).then(() => server.listen(
  env.PORT,
  env.HOST,
  () => {
    console.log(
      "\n======================================="
    );

    console.log(
      "🚀 Fazajoo Backend is running"
    );

    console.log(
      `🌐 http://${env.HOST}:${env.PORT}`
    );

    console.log(
      `❤️ http://${env.HOST}:${env.PORT}/api/health`
    );

    console.log(
      "🔐 Auth API enabled"
    );

    console.log(
      "💬 Chat API + Socket.IO enabled"
    );

    console.log(
      "🐘 PostgreSQL ready for connection"
    );

    console.log(
      "=======================================\n"
    );
  }
))).catch((error) => {
  console.error("E2E08, E2E06, E2E05 or CM03 startup protection failed:", error.code || error.name);
  process.exit(1);
});


function shutdown(
  signal
) {
  console.log(
    `\n${signal} received. Shutting down...`
  );

  io.close(
    () =>
      server.close(
        () =>
          process.exit(
            0
          )
      )
  );
}

process.on(
  "SIGINT",
  () =>
    shutdown(
      "SIGINT"
    )
);

process.on(
  "SIGTERM",
  () =>
    shutdown(
      "SIGTERM"
    )
);