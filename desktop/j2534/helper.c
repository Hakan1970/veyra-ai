/*
 * Veyra AI – Hilfsprogramm für J2534-Adapter (PassThru, SAE J2534-1 API 04.04).
 *
 * Die Treiber der Adapterhersteller sind DLLs, fast immer 32 Bit, und lassen sich nicht in die 64-Bit-App laden.
 * Dieses Programm lädt genau einen Treiber und führt Zeile für Zeile Befehle von der Standardeingabe aus.
 * Hängt oder stürzt ein Treiber ab, ist nur dieses Programm betroffen. Endet die Eingabe, wird alles geschlossen.
 *
 * Antwort je Befehl: "@ok …" oder "@err <J2534-Code> <Text>". Zeilen ohne "@" stammen vom Treiber.
 *
 *   list                                        registrierte Treiber, je Zeile "@dev <Name>\t<Hersteller>\t<DLL>"
 *   load <DLL-Pfad>
 *   open                                        → Firmware, DLL, API (durch Tab getrennt)
 *   connect <Protokoll> <Flags> <Baud>          ein Kanal zur Zeit
 *   disconnect
 *   filter <Typ> <TxFlags> <Maske> <Muster> <Flusskontrolle|->
 *   nofilter | clearrx
 *   write <TxFlags> <Daten> <Frist ms>
 *   read <Frist ms>                             → "<RxStatus>:<Daten>" …
 *   fastinit <Daten>                            → Antwort
 *   slowinit <Adresse>                          → Schlüsselbytes
 *   vbatt                                       → Millivolt
 * Zahlen und Daten sind hexadezimal, nur Baud und Frist dezimal.
 */
#define WIN32_LEAN_AND_MEAN
#define _CRT_SECURE_NO_WARNINGS
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define MAX_DATA 4128
#define BATCH 16

typedef struct {
    unsigned long ProtocolID, RxStatus, TxFlags, Timestamp, DataSize, ExtraDataIndex;
    unsigned char Data[MAX_DATA];
} PASSTHRU_MSG;

typedef struct { unsigned long NumOfBytes; unsigned char *BytePtr; } SBYTE_ARRAY;

enum { READ_VBATT = 3, FIVE_BAUD_INIT = 4, FAST_INIT = 5, CLEAR_RX_BUFFER = 8, CLEAR_MSG_FILTERS = 10 };
enum { ERR_TIMEOUT = 9, ERR_BUFFER_EMPTY = 16, ERR_BUFFER_OVERFLOW = 18 };
/* Eigene Codes ab 1000, damit sie nicht mit J2534-Codes verwechselt werden. */
enum { E_LOAD = 1000, E_USAGE = 1001 };

typedef long (WINAPI *OpenFn)(void *, unsigned long *);
typedef long (WINAPI *IdFn)(unsigned long);
typedef long (WINAPI *ConnectFn)(unsigned long, unsigned long, unsigned long, unsigned long, unsigned long *);
typedef long (WINAPI *MsgsFn)(unsigned long, PASSTHRU_MSG *, unsigned long *, unsigned long);
typedef long (WINAPI *FilterFn)(unsigned long, unsigned long, PASSTHRU_MSG *, PASSTHRU_MSG *, PASSTHRU_MSG *, unsigned long *);
typedef long (WINAPI *VersionFn)(unsigned long, char *, char *, char *);
typedef long (WINAPI *ErrorFn)(char *);
typedef long (WINAPI *IoctlFn)(unsigned long, unsigned long, void *, void *);

static OpenFn ptOpen;
static IdFn ptClose, ptDisconnect;
static ConnectFn ptConnect;
static MsgsFn ptRead, ptWrite;
static FilterFn ptFilter;
static VersionFn ptVersion;
static ErrorFn ptError;
static IoctlFn ptIoctl;

static unsigned long device, channel, protocol;
static int isOpen, isConnected;
static PASSTHRU_MSG msgs[BATCH];

static void err(long code, const char *text) {
    char buf[1024] = "";
    char *p;
    if (!text) {
        if (ptError) ptError(buf);
        buf[sizeof buf - 1] = 0;
        text = buf;
        for (p = buf; *p; p++) if (*p == '\r' || *p == '\n') *p = ' ';
    }
    printf("\n@err %ld %s\n", code, text);
}

static void ok(void) { printf("\n@ok\n"); }

static int status(long r) {
    if (r) { err(r, NULL); return 0; }
    return 1;
}

static void hex(const unsigned char *d, unsigned long n) {
    unsigned long i;
    for (i = 0; i < n; i++) printf("%02X", d[i]);
}

static int nibble(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    return -1;
}

/* Hexdaten in eine Nachricht; 0 bei Formatfehler. */
static int fill(PASSTHRU_MSG *m, unsigned long flags, const char *data) {
    size_t n = data ? strlen(data) : 0, i;
    memset(m, 0, sizeof *m);
    if (!n || n % 2 || n / 2 > MAX_DATA) return 0;
    for (i = 0; i < n; i += 2) {
        int hi = nibble(data[i]), lo = nibble(data[i + 1]);
        if (hi < 0 || lo < 0) return 0;
        m->Data[i / 2] = (unsigned char)(hi << 4 | lo);
    }
    m->ProtocolID = protocol;
    m->TxFlags = flags;
    m->DataSize = m->ExtraDataIndex = (unsigned long)(n / 2);
    return 1;
}

static void printWide(const wchar_t *w) {
    char out[MAX_PATH * 4];
    char *p;
    if (!WideCharToMultiByte(CP_UTF8, 0, w, -1, out, sizeof out, NULL, NULL)) return;
    for (p = out; *p; p++) if (*p == '\t' || *p == '\r' || *p == '\n') *p = ' ';
    fputs(out, stdout);
}

/* Liest die Registrierungssicht, die zur Bitbreite dieses Programms passt. */
static void list(void) {
    static const wchar_t *fields[] = { L"Name", L"Vendor", L"FunctionLibrary" };
    HKEY root;
    DWORD i, k;
    if (RegOpenKeyExW(HKEY_LOCAL_MACHINE, L"SOFTWARE\\PassThruSupport.04.04", 0, KEY_READ, &root) == ERROR_SUCCESS) {
        for (i = 0; ; i++) {
            wchar_t sub[256], val[3][MAX_PATH];
            DWORD n = 256;
            if (RegEnumKeyExW(root, i, sub, &n, NULL, NULL, NULL, NULL) != ERROR_SUCCESS) break;
            for (k = 0; k < 3; k++) {
                DWORD size = sizeof val[k];
                if (RegGetValueW(root, sub, fields[k], RRF_RT_REG_SZ, NULL, val[k], &size) != ERROR_SUCCESS) val[k][0] = 0;
            }
            if (!val[2][0]) continue;
            printf("\n@dev ");
            printWide(val[0][0] ? val[0] : sub); putchar('\t');
            printWide(val[1]); putchar('\t');
            printWide(val[2]); putchar('\n');
        }
        RegCloseKey(root);
    }
    ok();
}

static void load(const char *path) {
    wchar_t w[MAX_PATH];
    HMODULE dll;
    char text[64];
    if (ptOpen) { err(E_USAGE, "already loaded"); return; }
    if (!path || !MultiByteToWideChar(CP_UTF8, 0, path, -1, w, MAX_PATH)) { err(E_USAGE, "path"); return; }
    dll = LoadLibraryExW(w, NULL, LOAD_WITH_ALTERED_SEARCH_PATH);
    if (!dll) { sprintf(text, "LoadLibrary %lu", GetLastError()); err(E_LOAD, text); return; }
    ptClose = (IdFn)(void *)GetProcAddress(dll, "PassThruClose");
    ptConnect = (ConnectFn)(void *)GetProcAddress(dll, "PassThruConnect");
    ptDisconnect = (IdFn)(void *)GetProcAddress(dll, "PassThruDisconnect");
    ptRead = (MsgsFn)(void *)GetProcAddress(dll, "PassThruReadMsgs");
    ptWrite = (MsgsFn)(void *)GetProcAddress(dll, "PassThruWriteMsgs");
    ptFilter = (FilterFn)(void *)GetProcAddress(dll, "PassThruStartMsgFilter");
    ptVersion = (VersionFn)(void *)GetProcAddress(dll, "PassThruReadVersion");
    ptError = (ErrorFn)(void *)GetProcAddress(dll, "PassThruGetLastError");
    ptIoctl = (IoctlFn)(void *)GetProcAddress(dll, "PassThruIoctl");
    if (!ptClose || !ptConnect || !ptDisconnect || !ptRead || !ptWrite || !ptFilter || !ptIoctl) { err(E_LOAD, "not a J2534 04.04 driver"); return; }
    ptOpen = (OpenFn)(void *)GetProcAddress(dll, "PassThruOpen");
    if (!ptOpen) { err(E_LOAD, "not a J2534 04.04 driver"); return; }
    ok();
}

static void openDevice(void) {
    char v[3][256] = { "", "", "" };
    int i;
    char *p;
    if (!status(ptOpen(NULL, &device))) return;
    isOpen = 1;
    if (ptVersion) ptVersion(device, v[0], v[1], v[2]);
    for (i = 0; i < 3; i++) {
        v[i][255] = 0;
        for (p = v[i]; *p; p++) if ((unsigned char)*p < 32 || (unsigned char)*p > 126) *p = ' ';
    }
    printf("\n@ok %s\t%s\t%s\n", v[0], v[1], v[2]);
}

static void readMsgs(unsigned long timeout) {
    unsigned long n = 1, more = BATCH - 1, i;
    long r;
    memset(msgs, 0, sizeof msgs);
    /* Auf eine Nachricht warten, dann ohne Warten holen, was schon da ist. */
    r = ptRead(channel, msgs, &n, timeout);
    if (r && r != ERR_TIMEOUT && r != ERR_BUFFER_EMPTY && r != ERR_BUFFER_OVERFLOW) { err(r, NULL); return; }
    if (n > 1) n = 1;
    if (r == ERR_TIMEOUT || r == ERR_BUFFER_EMPTY) n = 0;
    if (n) {
        r = ptRead(channel, msgs + 1, &more, 0);
        if (r == 0 || r == ERR_TIMEOUT || r == ERR_BUFFER_OVERFLOW) n += more < BATCH ? more : 0;
    }
    printf("\n@ok");
    for (i = 0; i < n; i++) {
        printf(" %lX:", msgs[i].RxStatus);
        hex(msgs[i].Data, msgs[i].DataSize < MAX_DATA ? msgs[i].DataSize : MAX_DATA);
    }
    printf("\n");
}

static void closeAll(void) {
    if (isConnected) ptDisconnect(channel);
    if (isOpen) ptClose(device);
    isConnected = isOpen = 0;
}

int main(void) {
    static char line[16384];
    /* Fehlende DLLs sollen kein Dialogfenster öffnen. */
    SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOOPENFILEERRORBOX | SEM_NOGPFAULTERRORBOX);
    while (fgets(line, sizeof line, stdin)) {
        char *cmd, *a[5];
        int i;
        line[strcspn(line, "\r\n")] = 0;
        if (!strncmp(line, "load ", 5)) { load(line + 5); fflush(stdout); continue; }
        cmd = strtok(line, " ");
        if (!cmd) continue;
        for (i = 0; i < 5; i++) a[i] = strtok(NULL, " ");
#define NUM(i, base) (a[i] ? strtoul(a[i], NULL, base) : 0)
        if (!strcmp(cmd, "list")) list();
        else if (!ptOpen) err(E_USAGE, "no driver loaded");
        else if (!strcmp(cmd, "open")) { if (isOpen) err(E_USAGE, "already open"); else openDevice(); }
        else if (!isOpen) err(E_USAGE, "device not open");
        else if (!strcmp(cmd, "vbatt")) {
            unsigned long mv = 0;
            if (status(ptIoctl(device, READ_VBATT, NULL, &mv))) printf("\n@ok %lu\n", mv);
        }
        else if (!strcmp(cmd, "connect")) {
            if (isConnected) err(E_USAGE, "already connected");
            else {
                protocol = NUM(0, 16);
                if (status(ptConnect(device, protocol, NUM(1, 16), NUM(2, 10), &channel))) { isConnected = 1; ok(); }
            }
        }
        else if (!strcmp(cmd, "disconnect")) {
            long r = isConnected ? ptDisconnect(channel) : 0;
            isConnected = 0;
            if (status(r)) ok();
        }
        else if (!isConnected) err(E_USAGE, "no channel");
        else if (!strcmp(cmd, "filter")) {
            unsigned long id;
            int flow = a[4] && strcmp(a[4], "-");
            if (!fill(&msgs[0], NUM(1, 16), a[2]) || !fill(&msgs[1], NUM(1, 16), a[3]) || (flow && !fill(&msgs[2], NUM(1, 16), a[4]))) err(E_USAGE, "data");
            else if (status(ptFilter(channel, NUM(0, 16), &msgs[0], &msgs[1], flow ? &msgs[2] : NULL, &id))) ok();
        }
        else if (!strcmp(cmd, "nofilter")) { if (status(ptIoctl(channel, CLEAR_MSG_FILTERS, NULL, NULL))) ok(); }
        else if (!strcmp(cmd, "clearrx")) { if (status(ptIoctl(channel, CLEAR_RX_BUFFER, NULL, NULL))) ok(); }
        else if (!strcmp(cmd, "write")) {
            unsigned long n = 1;
            if (!fill(&msgs[0], NUM(0, 16), a[1])) err(E_USAGE, "data");
            else if (status(ptWrite(channel, &msgs[0], &n, NUM(2, 10)))) ok();
        }
        else if (!strcmp(cmd, "read")) readMsgs(NUM(0, 10));
        else if (!strcmp(cmd, "fastinit")) {
            if (!fill(&msgs[0], 0, a[0])) err(E_USAGE, "data");
            else {
                memset(&msgs[1], 0, sizeof msgs[1]);
                msgs[1].ProtocolID = protocol;
                if (status(ptIoctl(channel, FAST_INIT, &msgs[0], &msgs[1]))) { printf("\n@ok "); hex(msgs[1].Data, msgs[1].DataSize < MAX_DATA ? msgs[1].DataSize : 0); printf("\n"); }
            }
        }
        else if (!strcmp(cmd, "slowinit")) {
            unsigned char addr = (unsigned char)NUM(0, 16), key[2] = { 0, 0 };
            SBYTE_ARRAY in, out;
            in.NumOfBytes = 1; in.BytePtr = &addr;
            out.NumOfBytes = 2; out.BytePtr = key;
            if (status(ptIoctl(channel, FIVE_BAUD_INIT, &in, &out))) { printf("\n@ok "); hex(key, 2); printf("\n"); }
        }
        else err(E_USAGE, "unknown command");
        fflush(stdout);
    }
    closeAll();
    return 0;
}
