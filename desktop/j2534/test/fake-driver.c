/*
 * Nachgebauter J2534-Treiber für die Tests: simuliert Adapter und Fahrzeug.
 * Umgebungsvariable FAKE_CAR: can11 (Standard), can29, can11-250, kwp, iso9141, silent, unplug, hang.
 */
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    unsigned long ProtocolID, RxStatus, TxFlags, Timestamp, DataSize, ExtraDataIndex;
    unsigned char Data[4128];
} MSG_;
typedef struct { unsigned long NumOfBytes; unsigned char *BytePtr; } SBYTE_ARRAY;
#define API __declspec(dllexport) long WINAPI

static MSG_ q[64];
static int head, tail, awake, writes;
static unsigned long proto, baud, flags;
static unsigned long flow[10][2]; /* Muster, Flusskontrolle */
static int nflow, npass;
static unsigned long passMask, passPattern;

static int car(const char *name) {
    char v[32] = "can11";
    GetEnvironmentVariableA("FAKE_CAR", v, sizeof v);
    return !strcmp(v, name);
}

static void put(unsigned long status, const unsigned char *d, unsigned long n) {
    MSG_ *m = &q[tail++ % 64];
    memset(m, 0, sizeof *m);
    m->ProtocolID = proto; m->RxStatus = status; m->DataSize = m->ExtraDataIndex = n;
    memcpy(m->Data, d, n);
}

static unsigned long idOf(const unsigned char *d) { return (unsigned long)d[0] << 24 | d[1] << 16 | d[2] << 8 | d[3]; }

/* Antwort eines Steuergeräts über CAN: roh nur Einzelbotschaften, sonst durch passenden Flusskontrollfilter. */
static void canReply(unsigned long id, const unsigned char *d, unsigned long n) {
    unsigned char b[4128];
    int i;
    b[0] = (unsigned char)(id >> 24); b[1] = (unsigned char)(id >> 16); b[2] = (unsigned char)(id >> 8); b[3] = (unsigned char)id;
    if (proto == 5) {
        if (n > 7 || !npass || (id & passMask) != (passPattern & passMask)) return;
        memset(b + 4, 0x55, 8);
        b[4] = (unsigned char)n;
        memcpy(b + 5, d, n);
        put(flags & 0x100, b, 12);
        return;
    }
    for (i = 0; i < nflow; i++) if (flow[i][0] == id) {
        if (n > 7) put(0x02 | (flags & 0x100), b, 4);
        memcpy(b + 4, d, n);
        put(flags & 0x100, b, n + 4);
        return;
    }
}

/* Inhalt der Antwort auf OBD- und UDS-Dienste; 0 = keine Antwort. */
static unsigned long answer(int ecu, const unsigned char *r, unsigned long n, unsigned char *o) {
    if (n >= 2 && r[0] == 0x01 && r[1] == 0x00) { static const unsigned char a[] = { 0x41, 0x00, 0x18, 0x18, 0x00, 0x00 }; memcpy(o, a, 6); return 6; }
    if (r[0] == 0x01 && r[1] == 0x0c && !ecu) { static const unsigned char a[] = { 0x41, 0x0c, 0x0c, 0x80 }; memcpy(o, a, 4); return 4; }
    if (r[0] == 0x03) {
        static const unsigned char a[] = { 0x43, 0x04, 0x03, 0x01, 0x02, 0x01, 0x02, 0x63, 0x04, 0x20 }, b[] = { 0x43, 0x00 };
        if (ecu) { memcpy(o, b, 2); return 2; }
        memcpy(o, a, 10); return 10;
    }
    if (r[0] == 0x09 && r[1] == 0x02 && !ecu) { memcpy(o, "\x49\x02\x01WDD2193231A000001", 20); return 20; }
    if (r[0] == 0x22 && !ecu) { o[0] = 0x62; o[1] = r[1]; o[2] = r[2]; memcpy(o + 3, "04L906056KP", 11); return 14; }
    return 0;
}

static unsigned char sum(const unsigned char *d, unsigned long n) { unsigned char s = 0; while (n--) s = (unsigned char)(s + *d++); return s; }

/* K-Leitung: Antworten in Stücken zu sieben Bytes, hier samt Prüfsumme wie bei manchen Treibern. */
static void kReply(const unsigned char *d, unsigned long n) {
    unsigned char b[16];
    b[0] = proto == 4 ? (unsigned char)(0x80 | n) : 0x48;
    b[1] = proto == 4 ? 0xf1 : 0x6b;
    b[2] = 0x10;
    memcpy(b + 3, d, n);
    b[3 + n] = sum(b, 3 + n);
    put(0x02, b, 0);
    put(0, b, 4 + n);
}

API PassThruOpen(void *name, unsigned long *id) {
    (void)name;
    printf("Treiber schreibt auf die Standardausgabe"); /* darf das Protokoll nicht stören */
    if (car("hang")) Sleep(INFINITE);
    *id = 1;
    return 0;
}
API PassThruClose(unsigned long id) { (void)id; return 0; }
API PassThruConnect(unsigned long id, unsigned long p, unsigned long f, unsigned long b, unsigned long *ch) {
    (void)id; proto = p; flags = f; baud = b; *ch = 7; head = tail = nflow = npass = awake = 0;
    return p >= 3 && p <= 6 ? 0 : 3;
}
API PassThruDisconnect(unsigned long ch) { (void)ch; return 0; }
API PassThruReadVersion(unsigned long id, char *fw, char *dll, char *api) { (void)id; strcpy(fw, "1.0"); strcpy(dll, "2.0"); strcpy(api, "04.04"); return 0; }
API PassThruGetLastError(char *t) { strcpy(t, "Testfehler"); return 0; }

API PassThruStartMsgFilter(unsigned long ch, unsigned long type, MSG_ *mask, MSG_ *pat, MSG_ *fl, unsigned long *id) {
    (void)ch;
    if (proto == 6) {
        if (type != 3 || !fl || mask->DataSize != 4 || !(pat->TxFlags & 0x40)) return 10;
        if (nflow == 10) return 12;
        flow[nflow][0] = idOf(pat->Data); flow[nflow++][1] = idOf(fl->Data);
    } else {
        if (type != 1 || fl) return 10;
        npass = 1;
        if (proto == 5) { passMask = idOf(mask->Data); passPattern = idOf(pat->Data); }
    }
    *id = 1;
    return 0;
}

API PassThruWriteMsgs(unsigned long ch, MSG_ *m, unsigned long *n, unsigned long timeout) {
    unsigned char o[256];
    unsigned long len, i;
    (void)ch; (void)timeout; (void)n;
    if (car("unplug") && ++writes > 6) return 8;
    if (proto >= 5) {
        unsigned long id = idOf(m->Data);
        const unsigned char *r = m->Data + (proto == 5 ? 5 : 4);
        unsigned long rn = proto == 5 ? m->Data[4] : m->DataSize - 4;
        int ext = (flags & 0x100) != 0;
        if (((m->TxFlags & 0x100) != 0) != ext) return 10;
        if (car("silent") || car("kwp") || car("iso9141")) return 9;
        if (baud != (unsigned long)(car("can11-250") ? 250000 : 500000)) return 9;
        if (ext != car("can29")) return 0;
        put(0x09, m->Data, 4);
        if (id == (ext ? 0x18db33f1 : 0x7df)) {
            for (i = 0; i < 2; i++) if ((len = answer((int)i, r, rn, o)) != 0) canReply(ext ? (i ? 0x18daf118 : 0x18daf110) : 0x7e8 + i, o, len);
        } else if (id == 0x7e0 || id == 0x710) {
            unsigned long rx = id == 0x7e0 ? 0x7e8 : 0x77a;
            static const unsigned char wait[] = { 0x7f, 0x22, 0x78 };
            if (r[0] == 0x22) canReply(rx, wait, 3);
            if ((len = answer(0, r, rn, o)) != 0) canReply(rx, o, len);
        }
        return 0;
    }
    if (!awake) return 0;
    {
        const unsigned char *r = m->Data + 3;
        static const unsigned char head4[] = { 0x33, 0xf1 };
        if (proto == 4 && (m->Data[0] != (0xc0 | (m->DataSize - 3)) || memcmp(m->Data + 1, head4, 2))) return 0;
        if (proto == 3 && memcmp(m->Data, "\x68\x6a\xf1", 3)) return 0;
        if (r[0] == 0x03) { kReply((const unsigned char *)"\x43\x03\x01\x02\x01\x02\x63", 7); kReply((const unsigned char *)"\x43\x04\x20\x00\x00\x00\x00", 7); }
        else if ((len = answer(0, r, m->DataSize - 3, o)) != 0 && len <= 7) kReply(o, len);
    }
    return 0;
}

API PassThruReadMsgs(unsigned long ch, MSG_ *m, unsigned long *n, unsigned long timeout) {
    unsigned long want = *n, got = 0;
    (void)ch;
    while (got < want && head < tail) m[got++] = q[head++ % 64];
    *n = got;
    if (got == want) return 0;
    if (!got) { Sleep(timeout); return 16; }
    return timeout ? 9 : 0;
}

API PassThruIoctl(unsigned long h, unsigned long id, void *in, void *out) {
    (void)h;
    if (id == 3) { *(unsigned long *)out = 14100; return 0; }
    if (id == 8) { head = tail; return 0; }
    if (id == 10) { nflow = npass = 0; return 0; }
    if (id == 5) {
        MSG_ *o = out;
        if (!car("kwp") || proto != 4 || memcmp(((MSG_ *)in)->Data, "\xc1\x33\xf1\x81", 4)) return 7;
        memcpy(o->Data, "\x83\xf1\x10\xc1\xef\x8f\xc3", 7); o->DataSize = 7; awake = 1;
        return 0;
    }
    if (id == 4) {
        SBYTE_ARRAY *a = in, *k = out;
        if (!car("iso9141") || a->BytePtr[0] != 0x33) return 7;
        k->BytePtr[0] = k->BytePtr[1] = 0x08; awake = proto == 3;
        return 0;
    }
    return 15;
}
