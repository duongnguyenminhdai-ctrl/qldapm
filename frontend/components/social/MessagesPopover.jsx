"use client";

import { useEffect, useState, useRef } from "react";
import {
  MessageSquare,
  Search,
  Plus,
  Users,
  Check,
  Loader2,
  X,
  Sparkles,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { messagesApi, friendsApi, getAuthToken } from "@/lib/api";
import { connectSocket } from "@/lib/socket";
import { ICON_STROKE } from "@/lib/constants";
import { getConversationPreview } from "@/lib/utils";

export function MessagesPopover({ user, onSelectConversation }) {
  const [open, setOpen] = useState(false);
  const [conversations, setConversations] = useState([]);
  const [friends, setFriends] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(false);

  // Modal tạo chat / nhóm mới
  const [newChatModalOpen, setNewChatModalOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [selectedFriendIds, setSelectedFriendIds] = useState([]);
  const [creatingGroup, setCreatingGroup] = useState(false);

  const popoverRef = useRef(null);
  const authUserIdKey = String(user?.id || user?._id || "");

  // Load danh sách hội thoại và bạn bè
  const loadData = async () => {
    if (!authUserIdKey) return;
    setLoading(true);
    try {
      const [convRes, friendRes] = await Promise.all([
        messagesApi.getConversations(),
        friendsApi.list(),
      ]);
      setConversations(convRes?.data?.conversations || []);
      setFriends(friendRes?.data?.friends || []);
    } catch (err) {
      console.warn("Lỗi tải hội thoại:", err?.message || err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (authUserIdKey) loadData();
  }, [authUserIdKey]);

  // Lắng nghe socket realtime cập nhật status bạn bè và tin nhắn mới / thu hồi
  useEffect(() => {
    const socket = connectSocket();
    if (!socket) return;

    const authUserId = user?.id || user?._id;
    const syncAuth = () => {
      if (authUserId) {
        socket.emit("user:authenticate", { userId: authUserId, token: getAuthToken() });
      }
    };

    if (socket.connected) {
      syncAuth();
    }

    // Trạng thái online/offline của bạn bè thay đổi
    const handleFriendStatus = ({ userId, isOnline, lastSeen }) => {
      setFriends((prev) =>
        prev.map((f) =>
          String(f._id) === String(userId) ? { ...f, isOnline, lastSeen } : f
        )
      );

      setConversations((prev) =>
        prev.map((conv) => ({
          ...conv,
          participants: conv.participants.map((p) =>
            String(p._id) === String(userId) ? { ...p, isOnline, lastSeen } : p
          ),
        }))
      );
    };

    // Có tin nhắn mới hoặc tin nhắn thu hồi trong hội thoại bất kỳ
    const handleConversationUpdated = ({ conversationId, lastMessage, isRecalled, unreadCount } = {}) => {
      if (!conversationId) return;
      setConversations((prev) => {
        const foundIndex = prev.findIndex((c) => String(c._id) === String(conversationId));
        if (foundIndex === -1) {
          // Tải lại nếu chưa có
          loadData();
          return prev;
        }
        const updated = [...prev];
        const prevItem = updated[foundIndex];
        updated[foundIndex] = {
          ...prevItem,
          lastMessage: lastMessage || prevItem.lastMessage,
          unreadCount: typeof unreadCount === "number" ? Math.max(0, unreadCount) : prevItem.unreadCount || 0,
          updatedAt: isRecalled ? prevItem.updatedAt : new Date(),
        };
        if (isRecalled) return updated;
        // Đẩy lên đầu khi có tin mới
        const [target] = updated.splice(foundIndex, 1);
        return [target, ...updated];
      });
    };

    const handleConversationRead = ({ conversationId } = {}) => {
      if (!conversationId) return;
      setConversations((prev) =>
        prev.map((c) =>
          String(c._id) === String(conversationId) ? { ...c, unreadCount: 0 } : c
        )
      );
    };

    const handleMessageRecalled = (payload = {}) => {
      const targetConvId = String(payload?.conversationId || payload?.message?.conversationId || "");
      if (!targetConvId || (!payload?.lastMessage && !payload?.isLatestMessage)) return;
      handleConversationUpdated({
        conversationId: targetConvId,
        lastMessage: payload?.lastMessage || {
          text: "Tin nhắn đã bị thu hồi",
          isRecalled: true,
          isRevoked: true,
        },
        isRecalled: true,
      });
    };

    // Cuộc hội thoại mới được tạo
    const handleNewConversation = (conv) => {
      setConversations((prev) => {
        const id = conv._id || conv.id;
        if (prev.some((c) => String(c._id || c.id) === String(id))) return prev;
        return [conv, ...prev];
      });
    };

    // Có lời mời được chấp nhận qua socket -> thêm vào danh sách bạn bè
    const handleFriendAccepted = ({ friend }) => {
      if (!friend) return;
      const fId = friend._id || friend.id;
      setFriends((prev) => {
        if (prev.some((f) => String(f._id || f.id) === String(fId))) return prev;
        return [friend, ...prev];
      });
      // Tải lại danh sách để đồng bộ toàn bộ
      loadData();
    };

    // Khi bị hoặc thực hiện hủy kết bạn -> xóa khỏi danh sách bạn bè
    const handleFriendRemoved = ({ friendId } = {}) => {
      if (!friendId) return;
      setFriends((prev) => prev.filter((f) => String(f._id || f.id) !== String(friendId)));
      loadData();
    };

    const handleFriendStatusUpdated = ({ friendId, isFriend } = {}) => {
      if (isFriend === false && friendId) handleFriendRemoved({ friendId });
    };

    const handleConversationDeleted = ({ conversationId } = {}) => {
      if (!conversationId) return;
      setConversations((prev) => prev.filter((c) => String(c._id) !== String(conversationId)));
    };

    socket.on("connect", syncAuth);
    socket.on("friend:status-change", handleFriendStatus);
    socket.on("chat:conversation-updated", handleConversationUpdated);
    socket.on("conversation:updated", handleConversationUpdated);
    socket.on("chat:conversation-read", handleConversationRead);
    socket.on("chat:message-revoked", handleMessageRecalled);
    socket.on("chat:message-recalled", handleMessageRecalled);
    socket.on("message:recalled", handleMessageRecalled);
    socket.on("chat:conversation-created", handleNewConversation);
    socket.on("chat:conversation-deleted", handleConversationDeleted);
    socket.on("conversation:deleted", handleConversationDeleted);
    socket.on("friend:accepted", handleFriendAccepted);
    socket.on("friend_removed", handleFriendRemoved);
    socket.on("friend:removed", handleFriendRemoved);
    socket.on("friend_status_updated", handleFriendStatusUpdated);

    // Lắng nghe sự kiện kết bạn / hủy kết bạn nội bộ trên cùng tab
    const handleLocalFriendAccepted = (e) => {
      const friend = e.detail?.friend;
      if (friend) {
        const fId = friend._id || friend.id;
        setFriends((prev) => {
          if (prev.some((f) => String(f._id || f.id) === String(fId))) return prev;
          return [friend, ...prev];
        });
        loadData();
      }
    };
    const handleLocalFriendRemoved = (e) => {
      const friendId = e.detail?.friendId;
      if (friendId) {
        handleFriendRemoved({ friendId });
      }
    };
    if (typeof window !== "undefined") {
      window.addEventListener("vsr:friend-accepted", handleLocalFriendAccepted);
      window.addEventListener("friend:removed", handleLocalFriendRemoved);
      window.addEventListener("vsr:friend-removed", handleLocalFriendRemoved);
    }

    return () => {
      socket.off("connect", syncAuth);
      socket.off("friend:status-change", handleFriendStatus);
      socket.off("chat:conversation-updated", handleConversationUpdated);
      socket.off("conversation:updated", handleConversationUpdated);
      socket.off("chat:conversation-read", handleConversationRead);
      socket.off("chat:message-revoked", handleMessageRecalled);
      socket.off("chat:message-recalled", handleMessageRecalled);
      socket.off("message:recalled", handleMessageRecalled);
      socket.off("chat:conversation-created", handleNewConversation);
      socket.off("chat:conversation-deleted", handleConversationDeleted);
      socket.off("conversation:deleted", handleConversationDeleted);
      socket.off("friend:accepted", handleFriendAccepted);
      socket.off("friend_removed", handleFriendRemoved);
      socket.off("friend:removed", handleFriendRemoved);
      socket.off("friend_status_updated", handleFriendStatusUpdated);
      if (typeof window !== "undefined") {
        window.removeEventListener("vsr:friend-accepted", handleLocalFriendAccepted);
        window.removeEventListener("friend:removed", handleLocalFriendRemoved);
        window.removeEventListener("vsr:friend-removed", handleLocalFriendRemoved);
      }
    };
  }, [user]);

  // Đóng popover khi click ngoài
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [open]);

  // Số lượng bạn bè đang online & tổng tin nhắn chưa đọc
  const onlineFriendsCount = friends.filter((f) => f.isOnline).length;
  const totalUnreadMessages = conversations.reduce(
    (sum, c) => sum + Math.max(0, Number(c?.unreadCount || 0)),
    0
  );

  // Lọc hội thoại theo search query
  const filteredConversations = conversations.filter((conv) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    if (conv.isGroup) {
      return conv.name?.toLowerCase().includes(q);
    }
    const partner = conv.participants?.find(
      (p) => String(p._id) !== String(user?._id || user?.id)
    );
    return partner?.name?.toLowerCase().includes(q);
  });

  // Xử lý bắt đầu chat trực tiếp từ danh sách bạn bè
  const handleStartDirectChat = async (friendId) => {
    try {
      const res = await messagesApi.getOrCreateDirect(friendId);
      const conv = res?.data?.conversation;
      if (conv) {
        setConversations((prev) => {
          if (prev.some((c) => String(c._id) === String(conv._id))) return prev;
          return [conv, ...prev];
        });
        onSelectConversation(conv);
        setNewChatModalOpen(false);
        setOpen(false);
      }
    } catch (err) {
      console.error("Lỗi mở cuộc trò chuyện:", err);
    }
  };

  // Xử lý tạo nhóm
  const handleCreateGroup = async () => {
    if (selectedFriendIds.length === 0) return;
    setCreatingGroup(true);
    try {
      const res = await messagesApi.createGroup(groupName, selectedFriendIds);
      const conv = res?.data?.conversation;
      if (conv) {
        setConversations((prev) => [conv, ...prev]);
        onSelectConversation(conv);
        setNewChatModalOpen(false);
        setOpen(false);
        setGroupName("");
        setSelectedFriendIds([]);
      }
    } catch (err) {
      console.error("Lỗi tạo nhóm:", err);
    } finally {
      setCreatingGroup(false);
    }
  };

  const toggleSelectFriend = (id) => {
    setSelectedFriendIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  return (
    <div className="relative" ref={popoverRef}>
      <button
        onClick={() => setOpen(!open)}
        aria-label="Tin nhắn"
        className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-[#D4C9B6] bg-[#F2EDE2] text-[#5D5147] hover:bg-[#E5DEC9] hover:text-[#2E2620] dark:border-[#3a3128] dark:bg-[#201b18] dark:text-[#d8c8b4] shadow-sm backdrop-blur-md transition dark:hover:bg-[#26201c] dark:hover:text-[#f5ede3] active:scale-95 cursor-pointer"
      >
        <MessageSquare className="h-4 w-4" strokeWidth={ICON_STROKE} />
        {totalUnreadMessages > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-[#0084FF] px-1 text-[10px] font-bold text-white shadow-sm ring-2 ring-[#F2EDE2] dark:ring-[#181513]">
            {totalUnreadMessages > 99 ? "99+" : totalUnreadMessages}
          </span>
        )}
      </button>

      {/* Popover Messages kiểu Messenger */}
      {open && (
        <div className="absolute right-0 top-11 z-50 w-80 sm:w-96 rounded-2xl border border-[#D4C9B6] bg-[#F2EDE2] text-[#2E2620] dark:border-[#3a3128] dark:bg-[#1c1815] shadow-2xl backdrop-blur-sm animate-in fade-in zoom-in-95 duration-150 dark:text-[#f5ede3]">
          {/* Header */}
          <div className="border-b border-[#D4C9B6] dark:border-[#2d2620] p-3.5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold tracking-tight text-[#2E2620] dark:text-[#f5ede3]">
                  Messages
                </h3>
                <p className="text-[11px] text-[#5D5147] dark:text-[#75695e]">
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#9C7440] dark:bg-[#c3a47b] mr-1.5" />
                  {onlineFriendsCount} bạn bè đang online
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setNewChatModalOpen(true)}
                className="h-7 gap-1 rounded-lg border-[#D4C9B6] bg-[#EAE4D7] px-2 text-[11px] text-[#2E2620] hover:bg-[#E0D8C8] dark:border-[#3a3128] dark:bg-[#201b18] dark:text-[#d8c8b4] dark:hover:bg-[#26201c] dark:hover:text-[#f5ede3]"
              >
                <Plus className="h-3 w-3 text-[#9C7440] dark:text-[#c3a47b]" strokeWidth={ICON_STROKE} />
                Tạo nhóm
              </Button>
            </div>

            {/* Ô tìm kiếm */}
            <div className="relative mt-3">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7A6E63] dark:text-[#75695e]" strokeWidth={ICON_STROKE} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm kiếm cuộc trò chuyện..."
                className="w-full rounded-xl border border-[#CFC3AE] bg-[#EAE4D7] pl-8 pr-3 py-1.5 text-xs text-[#2E2620] placeholder:text-[#7A6E63] focus:border-[#9C7440] focus:outline-none focus:ring-1 focus:ring-[#9C7440] dark:border-[#3a3128] dark:bg-[#141210] dark:text-[#f5ede3] dark:placeholder:text-[#75695e] dark:focus:border-[#c3a47b] dark:focus:ring-[#c3a47b]"
              />
            </div>
          </div>

          {/* Danh sách hội thoại */}
          <div className="max-h-80 overflow-y-auto p-1.5 space-y-1">
            {/* Ghim V AI Agent ở đầu danh sách */}
            {(!searchQuery.trim() ||
              "v ai".includes(searchQuery.toLowerCase()) ||
              "ai".includes(searchQuery.toLowerCase())) && (
              <button
                type="button"
                onClick={() => {
                  onSelectConversation({
                    _id: "v_ai",
                    isAi: true,
                    name: "V AI",
                    isOnline: true,
                  });
                  setOpen(false);
                }}
                className="flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition hover:bg-[#E5DEC9] dark:hover:bg-zinc-800/60 bg-gradient-to-r from-[#9C7440]/15 via-[#9C7440]/5 to-transparent dark:from-amber-500/15 dark:via-amber-500/5 border border-[#9C7440]/30 dark:border-amber-500/20 group cursor-pointer"
              >
                <div className="relative shrink-0">
                  <div className="h-10 w-10 rounded-full p-[2px] bg-gradient-to-tr from-amber-400 via-rose-500 to-cyan-400 shadow-[0_0_10px_rgba(245,158,11,0.3)]">
                    <div className="w-full h-full rounded-full bg-[#F2EDE2] dark:bg-[#181310] flex items-center justify-center">
                      <Sparkles className="w-4 h-4 text-[#9C7440] dark:text-amber-300 drop-shadow-[0_0_6px_rgba(251,191,36,0.6)]" />
                    </div>
                  </div>
                  <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full ring-2 ring-[#F2EDE2] dark:ring-zinc-950 bg-emerald-500 dark:bg-emerald-400 shadow-[0_0_4px_rgba(52,211,153,0.8)]" />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="truncate text-xs font-serif font-bold text-[#855D2B] dark:text-amber-200">
                        V AI
                      </p>
                      <span className="px-1.5 py-0.5 rounded text-[8px] font-mono font-bold uppercase bg-[#9C7440]/15 text-[#855D2B] border border-[#9C7440]/40 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-400/40 shrink-0">
                        AI Agent
                      </span>
                    </div>
                    <span className="shrink-0 text-[10px] text-[#855D2B] dark:text-amber-400/80 font-medium">
                      24/7
                    </span>
                  </div>
                  <p className="truncate text-[11px] text-[#5D5147] dark:text-amber-300/85 mt-0.5">
                    Trợ lý học tập thông minh 24/7
                  </p>
                </div>
              </button>
            )}

            {filteredConversations.length === 0 ? (
              <div className="py-8 text-center text-[#5D5147] dark:text-zinc-500">
                <MessageSquare className="mx-auto h-7 w-7 text-[#9C7440]/50 dark:text-zinc-700 mb-1" strokeWidth={1.5} />
                <p className="text-xs">Chưa có cuộc trò chuyện nào</p>
                <Button
                  variant="link"
                  size="sm"
                  onClick={() => setNewChatModalOpen(true)}
                  className="mt-1 text-xs text-[#855D2B] hover:text-[#2E2620] dark:text-zinc-400 dark:hover:text-zinc-200"
                >
                  Bắt đầu nhắn tin với bạn bè
                </Button>
              </div>
            ) : (
              filteredConversations.map((conv, index) => {
                const myId = String(user?._id || user?.id || "");
                const isGroup = conv.isGroup;
                const partner = !isGroup
                  ? conv.participants?.find((p) => String(p._id) !== myId)
                  : null;

                const title = isGroup ? conv.name || "Nhóm trò chuyện" : partner?.name || "Bạn bè";
                const isOnline = !isGroup ? partner?.isOnline : false;
                const unreadCount = Math.max(0, Number(conv.unreadCount || 0));
                const isUnread = unreadCount > 0;
                const preview = getConversationPreview(conv, myId);

                return (
                  <button
                    key={`${conv._id || conv.id}-${index}`}
                    onClick={() => {
                      if (unreadCount > 0) {
                        setConversations((prev) =>
                          prev.map((c) =>
                            String(c._id) === String(conv._id) ? { ...c, unreadCount: 0 } : c
                          )
                        );
                      }
                      onSelectConversation(conv);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition group cursor-pointer ${
                      isUnread
                        ? "bg-[#0084FF]/10 hover:bg-[#0084FF]/15 dark:bg-[#0084FF]/12 dark:hover:bg-[#0084FF]/18"
                        : "hover:bg-[#E5DEC9] dark:hover:bg-[#26201c]"
                    }`}
                  >
                    <div className="relative shrink-0">
                      <Avatar className="h-10 w-10 border border-[#D4C9B6] dark:border-[#3a3128]">
                        <AvatarImage src={isGroup ? "" : partner?.avatar} />
                        <AvatarFallback className="text-xs font-medium bg-[#E5DEC9] text-[#5D5147] dark:bg-[#26201c] dark:text-[#d8c8b4]">
                          {isGroup ? (
                            <Users className="h-4 w-4" />
                          ) : (
                            partner?.name?.slice(0, 2).toUpperCase() || "U"
                          )}
                        </AvatarFallback>
                      </Avatar>
                      {!isGroup && (
                        <span
                          className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full ring-2 ring-[#F2EDE2] dark:ring-[#1c1815] ${
                            isOnline ? "bg-emerald-500" : "bg-[#A89B8D] dark:bg-zinc-600"
                          }`}
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-xs ${
                          isUnread
                            ? "font-bold text-[#1f1914] dark:text-white"
                            : "font-semibold text-[#2E2620] group-hover:text-[#141210] dark:text-[#f5ede3] dark:group-hover:text-white"
                        }`}
                      >
                        {title}
                      </p>
                      <div className="flex items-center gap-1 min-w-0 mt-0.5">
                        <p
                          className={`truncate text-[11px] ${
                            preview.isRecalled ? "italic opacity-80" : ""
                          } ${
                            isUnread
                              ? "font-semibold text-[#2E2620] dark:text-[#f5ede3]"
                              : "text-[#5D5147] dark:text-[#a89b8d]"
                          }`}
                        >
                          {preview.text}
                        </p>
                        {preview.timeText && (
                          <span
                            className={`shrink-0 text-[10px] ${
                              isUnread
                                ? "font-semibold text-[#006CE5] dark:text-[#7CC4FF]"
                                : "text-[#7A6E63] dark:text-[#8C7E72]"
                            }`}
                          >
                            · {preview.timeText}
                          </span>
                        )}
                      </div>
                    </div>

                    {isUnread && (
                      <div className="shrink-0 pl-1">
                        {unreadCount > 1 ? (
                          <span
                            className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#0084FF] px-1.5 text-[10px] font-bold leading-none text-white shadow-[0_0_8px_rgba(0,132,255,0.45)]"
                            title={`${unreadCount} tin nhắn chưa đọc`}
                          >
                            {unreadCount > 99 ? "99+" : unreadCount}
                          </span>
                        ) : (
                          <span
                            className="block h-2.5 w-2.5 rounded-full bg-[#0084FF] shadow-[0_0_8px_rgba(0,132,255,0.55)]"
                            title="Có tin nhắn mới chưa đọc"
                          />
                        )}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>

          {/* Footer popover */}
          <div className="border-t border-[#D4C9B6] dark:border-[#2d2620] p-2 text-center">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setNewChatModalOpen(true)}
              className="w-full text-xs text-[#5D5147] hover:text-[#2E2620] hover:bg-[#E5DEC9] dark:text-[#a89b8d] dark:hover:text-[#f5ede3] dark:hover:bg-[#26201c]"
            >
              + Cuộc trò chuyện mới
            </Button>
          </div>
        </div>
      )}

      {/* Dialog tạo chat / nhóm mới */}
      <Dialog open={newChatModalOpen} onOpenChange={setNewChatModalOpen}>
        <DialogContent className="max-w-md border-[#D4C9B6] bg-[#F2EDE2] text-[#2E2620] dark:border-[#3a3128] dark:bg-[#1c1815] dark:text-[#f5ede3] backdrop-blur-sm">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold text-[#2E2620] dark:text-[#f5ede3]">
              {selectedFriendIds.length > 1 ? "Tạo nhóm trò chuyện" : "Tin nhắn mới"}
            </DialogTitle>
            <DialogDescription className="text-xs text-[#5D5147] dark:text-[#a89b8d]">
              Chọn một bạn bè để nhắn tin trực tiếp, hoặc chọn nhiều bạn bè để tạo nhóm học tập.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#4A3F35] dark:text-[#d8c8b4]" htmlFor="input-group-name">
                Tên nhóm <span className="text-[#7A6E63] dark:text-[#8C7E72] font-normal">(bắt buộc khi tạo nhóm nhiều người)</span>
              </label>
              <input
                id="input-group-name"
                type="text"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Ví dụ: Nhóm ôn thi Toán Cao cấp, Team Dự án..."
                className="w-full rounded-xl border border-[#CFC3AE] bg-[#EAE4D7] px-3 py-2 text-sm text-[#2E2620] placeholder:text-[#7A6E63] focus:border-[#9C7440] focus:outline-none focus:ring-1 focus:ring-[#9C7440] dark:border-[#3a3128] dark:bg-[#141210] dark:text-[#f5ede3] dark:placeholder:text-[#75695e] dark:focus:border-[#c3a47b] dark:focus:ring-[#c3a47b]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#4A3F35] dark:text-[#d8c8b4]">
                Danh sách bạn bè ({friends.length})
              </label>

              <div className="max-h-60 overflow-y-auto rounded-xl border border-[#D4C9B6] bg-[#EAE4D7]/70 dark:border-[#3a3128] dark:bg-[#141210]/70 p-2 space-y-1">
                {friends.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#7A6E63] dark:text-[#8C7E72]">
                    Chưa có bạn bè. Hãy kết bạn bằng email trước nhé!
                  </p>
                ) : (
                  friends.map((friend) => {
                    const isSelected = selectedFriendIds.includes(friend._id);

                    return (
                      <div
                        key={friend._id}
                        onClick={() => toggleSelectFriend(friend._id)}
                        className={`flex items-center justify-between rounded-xl p-2 cursor-pointer transition ${
                          isSelected
                            ? "bg-[#9C7440]/15 border border-[#9C7440]/40 dark:bg-[#2a231c] dark:border-[#c3a47b]/40"
                            : "hover:bg-[#E0D8C8] dark:hover:bg-[#201b18] border border-transparent"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="relative">
                            <Avatar className="h-8 w-8 border border-[#D4C9B6] dark:border-[#3a3128]">
                              <AvatarImage src={friend.avatar} />
                              <AvatarFallback className="text-[10px] bg-[#E5DEC9] text-[#5D5147] dark:bg-[#26201c] dark:text-[#d8c8b4]">
                                {friend.name?.slice(0, 2).toUpperCase() || "U"}
                              </AvatarFallback>
                            </Avatar>
                            <span
                              className={`absolute bottom-0 right-0 h-2 w-2 rounded-full ring-1 ring-[#F2EDE2] dark:ring-[#141210] ${
                                friend.isOnline ? "bg-emerald-500" : "bg-[#A89B8D] dark:bg-zinc-600"
                              }`}
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-[#2E2620] dark:text-[#f5ede3]">
                              {friend.name}
                            </p>
                            <p className="truncate text-[10px] text-[#7A6E63] dark:text-[#8C7E72]">
                              {friend.isOnline ? "Đang online" : "Ngoại tuyến"}
                            </p>
                          </div>
                        </div>

                        <div
                          className={`flex h-5 w-5 items-center justify-center rounded-md border text-xs ${
                            isSelected
                              ? "border-[#9C7440] bg-[#9C7440] text-[#F7F4EC] dark:border-[#c3a47b] dark:bg-[#c3a47b] dark:text-[#141210]"
                              : "border-[#CFC3AE] bg-[#F2EDE2] dark:border-[#3a3128] dark:bg-[#201b18]"
                          }`}
                        >
                          {isSelected && <Check className="h-3 w-3" strokeWidth={2.5} />}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#D4C9B6] dark:border-[#2d2620]">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setNewChatModalOpen(false);
                  setSelectedFriendIds([]);
                  setGroupName("");
                }}
                className="text-[#5D5147] hover:text-[#2E2620] hover:bg-[#E5DEC9] dark:text-[#a89b8d] dark:hover:text-[#f5ede3] dark:hover:bg-[#26201c]"
              >
                Hủy
              </Button>

              {selectedFriendIds.length === 1 ? (
                <Button
                  size="sm"
                  onClick={() => handleStartDirectChat(selectedFriendIds[0])}
                  className="bg-[#9C7440] text-[#F7F4EC] hover:bg-[#855D2B] dark:bg-[#c3a47b] dark:text-[#141210] dark:hover:bg-[#d6b88f]"
                >
                  Nhắn tin
                </Button>
              ) : (
                <Button
                  size="sm"
                  disabled={selectedFriendIds.length < 2 || creatingGroup}
                  onClick={handleCreateGroup}
                  className="gap-2 bg-[#9C7440] text-[#F7F4EC] hover:bg-[#855D2B] dark:bg-[#c3a47b] dark:text-[#141210] dark:hover:bg-[#d6b88f]"
                >
                  {creatingGroup && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Tạo nhóm ({selectedFriendIds.length})
                </Button>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
