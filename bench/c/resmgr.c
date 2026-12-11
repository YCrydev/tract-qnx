/*
 * /dev/tract: a QNX resource manager in front of a tract model.
 *
 *   write(fd, input tensor as raw f32)   runs one inference
 *   read(fd, ...)                        returns the output tensor as raw f32
 *   cat /dev/tract-info                  human-readable status
 *
 * The inference itself is a callback into Rust. Requests arrive as QNX
 * messages, so the thread that runs the model inherits the priority of the
 * client that sent the request.
 */
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/iofunc.h>   /* before dispatch.h: it defines the OCB type the handlers use */
#include <sys/dispatch.h>
#include <sys/neutrino.h>
#include <sys/procmgr.h>
#include <sys/resmgr.h>
#include <sys/stat.h>

typedef size_t (*tract_infer_fn)(const void *in, size_t in_len, void *out, size_t out_cap);
typedef size_t (*tract_info_fn)(char *buf, size_t cap);

static resmgr_connect_funcs_t connect_funcs;
static resmgr_io_funcs_t io_funcs;
static iofunc_attr_t attr_dev, attr_info;
static tract_infer_fn g_infer;
static tract_info_fn g_info;
static unsigned char *g_in, *g_out;
static size_t g_in_len, g_out_cap, g_out_len;
static char g_info_buf[2048];
static size_t g_info_len;
static int g_fixed_priority;
static int g_dropped;

/* 1 once the abilities below are denied, locked, and the denial was checked. */
int tract_resmgr_abilities_dropped(void) { return g_dropped; }

/* tractd runs as root so it can register names under /dev. Once both names
 * are attached it needs none of root's other powers, so it gives them up:
 * each ability is denied and the setting is locked, which also covers any
 * code that later runs inside this process. Then it checks that the denial
 * holds by trying to register one more name, which must now be refused. */
static void drop_abilities(dispatch_t *dpp, resmgr_attr_t *rattr)
{
    const unsigned f = PROCMGR_ADN_ROOT | PROCMGR_ADN_NONROOT | PROCMGR_AOP_DENY | PROCMGR_AOP_LOCK;
    int rc = procmgr_ability(0,
        f | PROCMGR_AID_PATHSPACE, f | PROCMGR_AID_SPAWN, f | PROCMGR_AID_FORK,
        f | PROCMGR_AID_SETUID, f | PROCMGR_AID_SETGID, f | PROCMGR_AID_REBOOT,
        f | PROCMGR_AID_INTERRUPT, f | PROCMGR_AID_IO,
        PROCMGR_AID_EOL);
    if (rc != EOK) { printf("tractd: could not drop abilities (%s)\n", strerror(rc)); return; }

    static iofunc_attr_t attr_probe;
    iofunc_attr_init(&attr_probe, S_IFCHR | 0444, NULL, NULL);
    int id = resmgr_attach(dpp, rattr, "/dev/tract-denied", _FTYPE_ANY, 0, &connect_funcs, &io_funcs, &attr_probe);
    if (id == -1) {
        g_dropped = 1;
        printf("tractd: abilities denied and locked: pathspace spawn fork setuid setgid reboot interrupt io\n");
        printf("tractd: check: registering another name is now refused (%s)\n", strerror(errno));
    } else {
        resmgr_detach(dpp, id, 0);
        printf("tractd: abilities were set but a new name could still be registered\n");
    }
    fflush(stdout);
}

/* Control experiment: serve on a channel that does not inherit priority. */
void tract_resmgr_set_fixed_priority(int on) { g_fixed_priority = on; }

static int io_write(resmgr_context_t *ctp, io_write_t *msg, RESMGR_OCB_T *ocb)
{
    int status = iofunc_write_verify(ctp, msg, ocb, NULL);
    if (status != EOK) return status;
    if ((msg->i.xtype & _IO_XTYPE_MASK) != _IO_XTYPE_NONE) return ENOSYS;
    if (ocb->attr != &attr_dev) return EACCES;

    size_t n = _IO_WRITE_GET_NBYTES(msg);
    if (n != g_in_len) return EINVAL;               /* one whole input tensor per write */
    if (resmgr_msgread(ctp, g_in, n, sizeof(msg->i)) != (ssize_t)n) return EIO;

    g_out_len = g_infer(g_in, n, g_out, g_out_cap);
    if (g_out_len == 0) return EIO;
    ocb->offset = 0;
    _IO_SET_WRITE_NBYTES(ctp, n);
    return _RESMGR_NPARTS(0);
}

static int io_read(resmgr_context_t *ctp, io_read_t *msg, RESMGR_OCB_T *ocb)
{
    int status = iofunc_read_verify(ctp, msg, ocb, NULL);
    if (status != EOK) return status;
    if ((msg->i.xtype & _IO_XTYPE_MASK) != _IO_XTYPE_NONE) return ENOSYS;

    const unsigned char *src = g_out;
    size_t len = g_out_len;
    if (ocb->attr == &attr_info) {
        if (ocb->offset == 0) g_info_len = g_info(g_info_buf, sizeof g_info_buf);
        src = (const unsigned char *)g_info_buf;
        len = g_info_len;
    }
    size_t off = (size_t)ocb->offset;
    size_t left = off < len ? len - off : 0;
    size_t want = _IO_READ_GET_NBYTES(msg);
    size_t nb = want < left ? want : left;

    _IO_SET_READ_NBYTES(ctp, nb);
    if (nb == 0) return _RESMGR_NPARTS(0);
    SETIOV(ctp->iov, (void *)(src + off), nb);
    ocb->offset += nb;
    return _RESMGR_NPARTS(1);
}

/* Registers `dev` and `info` in the path space and serves requests forever.
 * Returns an errno value only if setup fails. */
int tract_resmgr_serve(const char *dev, const char *info, size_t in_len, size_t out_cap,
                       tract_infer_fn infer, tract_info_fn info_fn)
{
    g_infer = infer;
    g_info = info_fn;
    g_in_len = in_len;
    g_out_cap = out_cap;
    g_in = malloc(in_len);
    g_out = malloc(out_cap);
    if (!g_in || !g_out) return ENOMEM;

    dispatch_t *dpp;
    if (g_fixed_priority) {
        /* Same flags the dispatch layer uses for its own channel, plus
         * _NTO_CHF_FIXED_PRIORITY: receiving threads keep their own priority. */
        int chid = ChannelCreate(_NTO_CHF_FIXED_PRIORITY | _NTO_CHF_UNBLOCK | _NTO_CHF_DISCONNECT);
        if (chid == -1) return errno;
        dpp = dispatch_create_channel(chid, 0);
    } else {
        dpp = dispatch_create();
    }
    if (!dpp) return errno;

    resmgr_attr_t rattr;
    memset(&rattr, 0, sizeof rattr);
    rattr.nparts_max = 1;
    rattr.msg_max_size = 4096;

    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &connect_funcs, _RESMGR_IO_NFUNCS, &io_funcs);
    io_funcs.read = io_read;
    io_funcs.write = io_write;

    iofunc_attr_init(&attr_dev, S_IFCHR | 0666, NULL, NULL);
    iofunc_attr_init(&attr_info, S_IFCHR | 0444, NULL, NULL);
    if (resmgr_attach(dpp, &rattr, dev, _FTYPE_ANY, 0, &connect_funcs, &io_funcs, &attr_dev) == -1) return errno;
    if (resmgr_attach(dpp, &rattr, info, _FTYPE_ANY, 0, &connect_funcs, &io_funcs, &attr_info) == -1) return errno;

    drop_abilities(dpp, &rattr);

    dispatch_context_t *ctp = dispatch_context_alloc(dpp);
    if (!ctp) return errno;
    for (;;) {
        if (dispatch_block(ctp) == NULL) return errno;
        dispatch_handler(ctp);
    }
}
